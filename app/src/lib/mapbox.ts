import Mapbox from '@rnmapbox/maps';

// The Mapbox map SDK needs the public token (pk.…), from app/.env
// (EXPO_PUBLIC_MAPBOX_TOKEN) locally, or an EAS environment variable in cloud builds.
export const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '';
if (MAPBOX_TOKEN) Mapbox.setAccessToken(MAPBOX_TOKEN);

// Mapbox Standard: 3D buildings and landmarks, and day/dusk/night lighting.
export const MAP_STYLE = 'mapbox://styles/mapbox/standard';

export type LightPreset = 'dawn' | 'day' | 'dusk' | 'night';

// Match the map's lighting to the time of day.
export function lightPresetForNow(date = new Date()): LightPreset {
  const h = date.getHours();
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 17) return 'day';
  if (h >= 17 && h < 19) return 'dusk';
  return 'night';
}

// Metres per screen pixel at a zoom level and latitude (Web Mercator).
export function metresPerPixel(zoom: number, latitude: number): number {
  return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}
