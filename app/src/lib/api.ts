import Constants from 'expo-constants';

// Talking to the RideSync server (server/ in this repo).

export type Place = { name: string; address?: string; latitude: number; longitude: number };

export type User = { id: string; name: string };

export type Member = { id: string; name: string; joined_at: string; last_seen: string | null };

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

async function request<T>(path: string, init?: RequestInit & { signal?: AbortSignal }): Promise<T> {
  const url = `${baseUrl()}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
        ...init?.headers,
      },
      signal: init?.signal ?? AbortSignal.timeout(15_000),
    });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw e; // cancelled on purpose
    throw new ApiError(`Can't reach the RideSync server at ${baseUrl()}. Is it running (./dev.sh)?`, 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(body?.error ?? `Server error (${res.status}).`, res.status);
  return body as T;
}

export function createUser(name: string): Promise<{ user: User; token: string }> {
  return request('/users', { method: 'POST', body: JSON.stringify({ name }) });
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

export function joinTrip(code: string): Promise<TripDetails> {
  return request('/trips/join', { method: 'POST', body: JSON.stringify({ code }) });
}

export function getTrip(id: string): Promise<TripDetails> {
  return request(`/trips/${encodeURIComponent(id)}`);
}
