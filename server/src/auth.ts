import { createHash, randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pool } from './db.js';
import { ApiError } from './errors.js';

// Who is making a request. People sign in with Google (google.ts) or continue as
// a guest with just a name. Each phone gets its own random token (a session) and
// sends it on every request. Only the token's hash is stored.

export type User = { id: string; name: string; email: string | null; avatar_url: string | null };

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await pool.query('INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)', [hash(token), userId]);
  return token;
}

export async function createUser(name: string): Promise<{ user: User; token: string }> {
  const { rows } = await pool.query<User>('INSERT INTO users (name) VALUES ($1) RETURNING id, name, email, avatar_url', [name]);
  return { user: rows[0], token: await createSession(rows[0].id) };
}

export async function renameUser(id: string, name: string): Promise<User> {
  const { rows } = await pool.query<User>('UPDATE users SET name = $2 WHERE id = $1 RETURNING id, name, email, avatar_url', [id, name]);
  return rows[0];
}

// Signs out the phone holding this token; the rider's other phones stay signed in.
export async function endSession(token: string) {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
  await pool.query('UPDATE users SET token_hash = NULL WHERE token_hash = $1', [hash(token)]);
}

// Deletes the user and their trip memberships. Refused while a trip they created or lead exists.
export async function deleteUser(id: string) {
  try {
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
  } catch (e) {
    if ((e as { code?: string }).code === '23503') {
      throw new ApiError(409, "You created or lead a trip, so your account can't be deleted.");
    }
    throw e;
  }
}

export async function userFromToken(token: unknown): Promise<User | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const { rows } = await pool.query<User>(
    // users.token_hash: sign-ins from before the sessions table.
    `SELECT id, name, email, avatar_url FROM users
      WHERE id = (SELECT user_id FROM sessions WHERE token_hash = $1) OR token_hash = $1`,
    [hash(token)],
  );
  return rows[0] ?? null;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
}

export function bearerToken(req: Request): string | null {
  const header = req.header('authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

// Express middleware: reads "Authorization: Bearer <token>" and sets req.user.
export async function requireUser(req: Request, res: Response, next: NextFunction) {
  await optionalUser(req, res, () => {});
  if (!req.user) throw new ApiError(401, 'Please sign in again.');
  next();
}

export async function optionalUser(req: Request, _res: Response, next: NextFunction) {
  req.user = (await userFromToken(bearerToken(req))) ?? undefined;
  next();
}

export function currentUser(req: Request): User {
  if (!req.user) throw new ApiError(401, 'Not signed in.');
  return req.user;
}
