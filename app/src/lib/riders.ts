import type { ImageSourcePropType } from 'react-native';
import { BIKE_DIRECTIONS, BIKE_SPRITES } from './bikeSprites';

// Rider colours, and which 3D bike sprite each rider gets.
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

// The pre-rendered 3D bike for a rider, seen from the camera's direction.
// relativeHeading: the bike's heading minus the map camera's heading, in degrees.
export function bikeSprite(id: string, isMe: boolean, relativeHeading: number): ImageSourcePropType {
  const set = BIKE_SPRITES[isMe ? 'me' : `p${paletteIndex(id)}`];
  const step = 360 / BIKE_DIRECTIONS;
  const index = Math.round((((relativeHeading % 360) + 360) % 360) / step) % BIKE_DIRECTIONS;
  return set[index];
}
