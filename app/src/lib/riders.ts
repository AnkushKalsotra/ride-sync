// Rider colours, and which 3D bike model each rider gets.
// Keep in sync with COLORS in scripts/generate-bike-models.mjs.

export const MY_COLOR = '#1f6feb';
export const PALETTE = ['#e5534b', '#f0883e', '#c69026', '#57ab5a', '#39c5cf', '#986ee2', '#e275ad', '#6cb6ff'];

// A stable index per rider, from their id, so a friend keeps the same colour on every phone.
function paletteIndex(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % PALETTE.length;
}

export function riderColor(id: string): string {
  return PALETTE[paletteIndex(id)];
}

// Model ids, as registered with Mapbox in <Models>.
export function riderModelId(id: string, isMe: boolean): string {
  return isMe ? 'bike-me' : `bike-p${paletteIndex(id)}`;
}

/* eslint-disable @typescript-eslint/no-require-imports -- require() is how React Native bundles asset files */
export const BIKE_MODELS: Record<string, number> = {
  'bike-me': require('../../assets/models/bike-me.glb'),
  'bike-p0': require('../../assets/models/bike-p0.glb'),
  'bike-p1': require('../../assets/models/bike-p1.glb'),
  'bike-p2': require('../../assets/models/bike-p2.glb'),
  'bike-p3': require('../../assets/models/bike-p3.glb'),
  'bike-p4': require('../../assets/models/bike-p4.glb'),
  'bike-p5': require('../../assets/models/bike-p5.glb'),
  'bike-p6': require('../../assets/models/bike-p6.glb'),
  'bike-p7': require('../../assets/models/bike-p7.glb'),
};
/* eslint-enable @typescript-eslint/no-require-imports */
