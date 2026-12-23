import Constants from 'expo-constants';

// Talking to the RideSync server (server/ in this repo).

export type Place = { name: string; address?: string; latitude: number; longitude: number };

export type User = { id: string; name: string; email?: string | null; avatar_url?: string | null };

export type Member = { id: string; name: string; avatar_url?: string | null; joined_at: string; last_seen: string | null };

// One turn instruction (from Mapbox Directions, saved with the trip).
export type RouteStep = {
  location: [number, number]; // [longitude, latitude] of the manoeuvre
  type: string; // depart, turn, fork, roundabout, arrive, ...
  modifier: string | null; // left, slight right, sharp left, straight, uturn, ...
  instruction: string;
  street: string;
  distance_m: number;
};

export type Trip = {
  id: string;
  join_code: string;
  name: string;
  creator_id: string;
  leader_id: string;
  source: Place;
  destination: Place;
  route: { type: 'LineString'; coordinates: [number, number][] }; // [longitude, latitude] pairs
  steps: RouteStep[];
  route_version: number;
  distance_m: number;
  duration_s: number;
  status: 'planned' | 'active' | 'ended';
  created_at: string;
};

// A ride in the Home list (no route line).
export type TripSummary = Pick<
  Trip,
  'id' | 'join_code' | 'name' | 'leader_id' | 'source' | 'destination' | 'distance_m' | 'duration_s' | 'created_at'
> & { members: Pick<Member, 'id' | 'name' | 'avatar_url'>[] };

export type TripDetails = { trip: Trip; members: Member[] };

// Where the server is. Set EXPO_PUBLIC_API_URL in app/.env to override.
// Otherwise use the computer running Metro (the phone already reaches it), on port 3000.
export function baseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}

// The signed-in rider's token, set by the session (src/lib/session.tsx).
let authToken: string | null = null;
export function setApiToken(token: string | null) {
  authToken = token;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// The free server sleeps when nobody uses it and takes about a minute to wake.
// While that happens the app shows a banner (components/WakingBanner.tsx).
let waking = false;
const wakingListeners = new Set<() => void>();
export const isWaking = () => waking;
export function onWakingChange(listener: () => void) {
  wakingListeners.add(listener);
  return () => void wakingListeners.delete(listener);
}
function setWaking(next: boolean) {
  waking = next;
  wakingListeners.forEach((l) => l());
}

let wakeUp: Promise<boolean> | null = null;
// Asks until the server answers (up to 90 s). Everyone who's waiting shares one loop.
export function wakeServer(): Promise<boolean> {
  wakeUp ??= (async () => {
    const slow = setTimeout(() => setWaking(true), 2500); // awake servers answer well before this
    try {
      const giveUp = Date.now() + 90_000;
      let offline = 0;
      while (Date.now() < giveUp) {
        try {
          const res = await fetch(`${baseUrl()}/health`, { signal: AbortSignal.timeout(20_000) });
          if (res.ok) return true;
          offline = 0;
        } catch (e) {
          // An instant network failure means no connection, not a sleeping server.
          if (!(e instanceof Error && /abort|timeout/i.test(e.name)) && ++offline >= 3) return false;
        }
        await new Promise((r) => setTimeout(r, 2500));
      }
      return false;
    } finally {
      clearTimeout(slow);
      setWaking(false);
      wakeUp = null;
    }
  })();
  return wakeUp;
}

async function request<T>(path: string, init?: RequestInit, retry = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
        ...init?.headers,
      },
      signal: init?.signal ?? AbortSignal.timeout(20_000),
    });
  } catch (e) {
    if (init?.signal?.aborted) throw e; // cancelled on purpose
    const isRead = !init?.method || init.method === 'GET'; // safe to send twice
    if (retry && isRead && !init?.signal && (await wakeServer())) return request<T>(path, init, false);
    throw new ApiError("Can't reach RideSync. Check your internet connection and try again.", 0);
  }
  const body = await res.json().catch(() => null);
  // A gateway error page (not our JSON) means the request never reached the server: it's waking up.
  if (retry && !body && res.status >= 502 && res.status <= 504) {
    if (await wakeServer()) return request<T>(path, init, false);
    throw new ApiError("RideSync's server isn't answering. Try again in a minute.", 0);
  }
  if (!res.ok) throw new ApiError(body?.error ?? `Something went wrong on the server (${res.status}).`, res.status);
  return body as T;
}

export function createUser(name: string): Promise<{ user: User; token: string }> {
  return request('/users', { method: 'POST', body: JSON.stringify({ name }) });
}

export async function renameMe(name: string): Promise<User> {
  const { user } = await request<{ user: User }>('/me', { method: 'PATCH', body: JSON.stringify({ name }) });
  return user;
}

export function endSession(): Promise<unknown> {
  return request('/session', { method: 'DELETE', signal: AbortSignal.timeout(8000) });
}

// Google sign-in, steps 1 and 3 (see server/src/google.ts).
export function startGoogle(redirect: string, challenge: string): Promise<{ url: string }> {
  return request('/auth/google/start', { method: 'POST', body: JSON.stringify({ redirect, challenge }) });
}
export function finishGoogle(code: string, verifier: string): Promise<{ user: User; token: string }> {
  return request('/auth/google/finish', { method: 'POST', body: JSON.stringify({ code, verifier }) });
}

export async function getMe(): Promise<User> {
  const { user } = await request<{ user: User }>('/me');
  return user;
}

export async function searchPlaces(
  query: string,
  near: { latitude: number; longitude: number } | null,
  signal?: AbortSignal,
): Promise<Place[]> {
  const params = new URLSearchParams({ q: query });
  if (near) {
    params.set('lat', String(near.latitude));
    params.set('lng', String(near.longitude));
  }
  const { places } = await request<{ places: Place[] }>(`/places?${params}`, { signal });
  return places;
}

export function createTrip(input: { name: string; source: Place; destination: Place }): Promise<TripDetails> {
  return request('/trips', { method: 'POST', body: JSON.stringify(input) });
}

export async function getMyTrips(): Promise<TripSummary[]> {
  const { trips } = await request<{ trips: TripSummary[] }>('/trips');
  return trips;
}

export function joinTrip(code: string): Promise<TripDetails> {
  return request('/trips/join', { method: 'POST', body: JSON.stringify({ code }) });
}

export function getTrip(id: string): Promise<TripDetails> {
  return request(`/trips/${encodeURIComponent(id)}`);
}
