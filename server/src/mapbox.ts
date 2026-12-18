import { config } from './config.js';

// Calls to Mapbox's web APIs. The token lives only on the server.

export type Place = { name: string; address: string; latitude: number; longitude: number };
export type LngLat = [number, number];
export type Route = {
  geometry: { type: 'LineString'; coordinates: LngLat[] };
  distance_m: number;
  duration_s: number;
};

// An error whose message is safe to show to the app user, with an HTTP status.
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function token(): string {
  if (!config.mapboxToken) {
    throw new ApiError(503, 'Place search and routes are not set up yet: add MAPBOX_TOKEN to server/.env.');
  }
  return config.mapboxToken;
}

async function getJson(url: URL): Promise<{ status: number; body: any }> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ApiError(502, "Couldn't reach Mapbox. Check the server's internet connection.");
  }
  const body = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) {
    throw new ApiError(502, 'Mapbox rejected the token. Check MAPBOX_TOKEN in server/.env.');
  }
  return { status: res.status, body };
}

// Forward geocoding (Geocoding API v6) with autocomplete, biased towards `near`.
export async function searchPlaces(query: string, near?: { latitude: number; longitude: number }): Promise<Place[]> {
  const url = new URL('https://api.mapbox.com/search/geocode/v6/forward');
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '6');
  url.searchParams.set('autocomplete', 'true');
  url.searchParams.set('language', 'en');
  if (near) url.searchParams.set('proximity', `${near.longitude},${near.latitude}`);
  url.searchParams.set('access_token', token());

  const { status, body } = await getJson(url);
  if (status !== 200 || !Array.isArray(body?.features)) {
    throw new ApiError(502, body?.message ?? `Place search failed (Mapbox ${status}).`);
  }

  return body.features.map((f: any): Place => {
    const [longitude, latitude] = f.geometry.coordinates as LngLat;
    return {
      name: f.properties?.name ?? f.properties?.full_address ?? 'Unnamed place',
      address: f.properties?.place_formatted ?? '',
      latitude,
      longitude,
    };
  });
}

// Directions API v5: the full route line between two points, as GeoJSON.
export async function getRoute(from: LngLat, to: LngLat): Promise<Route> {
  const coords = `${from[0]},${from[1]};${to[0]},${to[1]}`;
  const url = new URL(`https://api.mapbox.com/directions/v5/${config.routeProfile}/${coords}`);
  url.searchParams.set('geometries', 'geojson');
  url.searchParams.set('overview', 'full');
  url.searchParams.set('access_token', token());

  const { status, body } = await getJson(url);
  if (body?.code === 'NoRoute' || body?.code === 'NoSegment') {
    throw new ApiError(422, 'No road route found between these places. Try points closer to a road.');
  }
  const route = body?.routes?.[0];
  if (status !== 200 || body?.code !== 'Ok' || !route) {
    throw new ApiError(502, body?.message ?? `Route lookup failed (Mapbox ${status}).`);
  }
  return { geometry: route.geometry, distance_m: route.distance, duration_s: route.duration };
}
