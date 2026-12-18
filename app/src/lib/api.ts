import Constants from 'expo-constants';

// Talking to the RideSync server (server/ in this repo).

export type Place = { name: string; address?: string; latitude: number; longitude: number };

export type Trip = {
  id: string;
  name: string;
  source: Place;
  destination: Place;
  route: { type: 'LineString'; coordinates: [number, number][] }; // [longitude, latitude] pairs
  route_version: number;
  distance_m: number;
  duration_s: number;
  status: 'planned' | 'active' | 'ended';
  created_at: string;
};

// Where the server is. Set EXPO_PUBLIC_API_URL in app/.env to override.
// Otherwise use the computer running Metro (the phone already reaches it), on port 3000.
function baseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit & { signal?: AbortSignal }): Promise<T> {
  const url = `${baseUrl()}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { 'content-type': 'application/json', ...init?.headers },
      signal: init?.signal ?? AbortSignal.timeout(15_000),
    });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw e; // cancelled on purpose
    throw new ApiError(`Can't reach the RideSync server at ${baseUrl()}. Is it running (npm run dev in server/)?`);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(body?.error ?? `Server error (${res.status}).`);
  return body as T;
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

export async function createTrip(input: { name: string; source: Place; destination: Place }): Promise<Trip> {
  const { trip } = await request<{ trip: Trip }>('/trips', { method: 'POST', body: JSON.stringify(input) });
  return trip;
}

export async function getTrip(id: string): Promise<Trip> {
  const { trip } = await request<{ trip: Trip }>(`/trips/${encodeURIComponent(id)}`);
  return trip;
}
