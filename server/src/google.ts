import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { createSession, optionalUser, type User } from './auth.js';
import { config } from './config.js';
import { pool } from './db.js';
import { ApiError, parse } from './errors.js';
import { messagePage } from './pages.js';

// Sign in with Google, run by the server so it works in Expo Go (no native code).
//
//   1. App → POST /auth/google/start { redirect, challenge } → { url } of Google's sign-in page.
//      The app opens it in the phone's browser. `challenge` is the sha256 of a secret only the app has.
//   2. Google → GET /auth/google/callback: we swap Google's code for the person's profile, then
//      send the browser back to the app with a one-time code.
//   3. App → POST /auth/google/finish { code, verifier } → { user, token }.
//      Needs the secret from step 1, so a stolen or misdirected code is useless on its own.

export const google = Router();

const EXPIRES_MS = 10 * 60_000;
const MAX_WAITING = 1000;

type Attempt = { redirect: string; challenge: string; linkUserId: string | null; expires: number };
type Profile = { sub: string; name: string; email: string | null; picture: string | null };
// In memory: this is one small server, and a restart only means tapping the button again.
const attempts = new Map<string, Attempt>(); // state → sign-in waiting for Google
const finished = new Map<string, Attempt & { profile: Profile }>(); // one-time code → ready for the app

const randomId = () => randomBytes(32).toString('base64url');

function remember<T extends { expires: number }>(map: Map<string, T>, key: string, value: T) {
  const now = Date.now();
  for (const [k, v] of map) if (v.expires < now) map.delete(k);
  if (map.size >= MAX_WAITING) throw new ApiError(503, 'Too many sign-ins right now. Try again in a few minutes.');
  map.set(key, value);
}

// Each entry can be used once.
function take<T extends { expires: number }>(map: Map<string, T>, key: string): T | null {
  const value = map.get(key);
  map.delete(key);
  return value && value.expires > Date.now() ? value : null;
}

// Only send people back to RideSync: the published app in Expo Go, a standalone
// build, or a development copy on a local network.
export function isAppLink(link: string): boolean {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === 'ridesync:') return true;
  if (url.protocol !== 'exp:' && url.protocol !== 'exps:') return false;
  if (url.hostname === 'u.expo.dev') return url.pathname.startsWith(`/${config.easProjectId}/`);
  return /^(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/.test(url.hostname);
}

function withParam(link: string, key: string, value: string): string {
  return `${link}${link.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;
}

const callbackUrl = () => `${config.publicUrl}/auth/google/callback`;

google.post('/start', optionalUser, (req, res) => {
  if (!config.google) throw new ApiError(503, "Google sign-in isn't set up on the server yet. Continue as a guest for now.");
  const body = parse(
    z.object({
      redirect: z.string().max(500).refine(isAppLink, 'Not a RideSync app link.'),
      challenge: z.string().regex(/^[0-9a-f]{64}$/),
    }),
    req.body,
  );
  const state = randomId();
  remember(attempts, state, { ...body, linkUserId: req.user?.id ?? null, expires: Date.now() + EXPIRES_MS });
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: callbackUrl(),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
});

google.get('/callback', async (req, res) => {
  const { state, code, error } = req.query;
  const attempt = typeof state === 'string' ? take(attempts, state) : null;
  if (!attempt) {
    res.status(400).send(messagePage('This sign-in has expired', 'Go back to RideSync and tap “Continue with Google” again.'));
    return;
  }
  if (typeof code !== 'string') {
    res.redirect(withParam(attempt.redirect, 'error', error === 'access_denied' ? 'cancelled' : 'failed'));
    return;
  }
  let profile: Profile;
  try {
    profile = await fetchProfile(code);
  } catch (e) {
    console.error('Google sign-in failed:', e instanceof Error ? e.message : e);
    res.redirect(withParam(attempt.redirect, 'error', 'failed'));
    return;
  }
  const oneTime = randomId();
  remember(finished, oneTime, { ...attempt, profile, expires: Date.now() + EXPIRES_MS });
  res.redirect(withParam(attempt.redirect, 'code', oneTime));
});

google.post('/finish', async (req, res) => {
  const { code, verifier } = parse(z.object({ code: z.string().max(100), verifier: z.string().min(32).max(200) }), req.body);
  const done = take(finished, code);
  const proof = createHash('sha256').update(verifier).digest();
  if (!done || !timingSafeEqual(proof, Buffer.from(done.challenge, 'hex'))) {
    throw new ApiError(400, 'This sign-in has expired. Try again.');
  }
  const user = await saveProfile(done.profile, done.linkUserId);
  res.json({ user, token: await createSession(user.id) });
});

async function fetchProfile(code: string): Promise<Profile> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.google!.clientId,
      client_secret: config.google!.clientSecret,
      redirect_uri: callbackUrl(),
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await response.json()) as { id_token?: string; error?: string };
  if (!response.ok || !body.id_token) throw new Error(`token exchange: ${response.status} ${body.error ?? ''}`);
  // The token came straight from Google over HTTPS, so its signature needn't be checked again.
  const claims = z
    .object({
      aud: z.literal(config.google!.clientId),
      iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
      sub: z.string().min(1),
      name: z.string().optional(),
      email: z.string().optional(),
      picture: z.string().optional(),
    })
    .parse(JSON.parse(Buffer.from(body.id_token.split('.')[1] ?? '', 'base64url').toString()));
  const name = claims.name?.trim() || claims.email?.split('@')[0] || 'Rider';
  return {
    sub: claims.sub,
    name: name.slice(0, 40),
    email: claims.email ?? null,
    picture: claims.picture?.startsWith('https://') ? claims.picture : null,
  };
}

const COLUMNS = 'id, name, email, avatar_url';

// Known Google account → that rider. Otherwise upgrade the guest who asked
// (they keep their name and rides), or make a new rider.
async function saveProfile(p: Profile, linkUserId: string | null): Promise<User> {
  const known = await pool.query<User>(
    `UPDATE users SET email = $2, avatar_url = $3 WHERE google_sub = $1 RETURNING ${COLUMNS}`,
    [p.sub, p.email, p.picture],
  );
  if (known.rows[0]) return known.rows[0];
  if (linkUserId) {
    const linked = await pool.query<User>(
      `UPDATE users SET google_sub = $1, email = $2, avatar_url = $3 WHERE id = $4 AND google_sub IS NULL RETURNING ${COLUMNS}`,
      [p.sub, p.email, p.picture, linkUserId],
    );
    if (linked.rows[0]) return linked.rows[0];
  }
  const { rows } = await pool.query<User>(
    `INSERT INTO users (name, google_sub, email, avatar_url) VALUES ($1, $2, $3, $4)
     ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email, avatar_url = EXCLUDED.avatar_url
     RETURNING ${COLUMNS}`,
    [p.name, p.sub, p.email, p.picture],
  );
  return rows[0];
}
