import type { RouteStep } from './api';
import type { Coords } from './geo';

// Turn-by-turn maths: where a rider is along the route, the next turn, and
// what's left. Uses a flat-earth approximation around the route, which is
// accurate to well under a metre at city/ride scales.

type Prepared = {
  pts: { x: number; y: number }[]; // route vertices in metres (local plane)
  cum: number[]; // distance along the route at each vertex
  total: number;
  stepAlong: number[]; // distance along the route of each step's manoeuvre
  toXY: (c: Coords) => { x: number; y: number };
};

export type NavState = {
  alongM: number; // how far along the route the rider is
  remainingM: number;
  offRouteM: number; // distance from the route line
  next: RouteStep | null; // the next manoeuvre ahead
  nextInM: number | null;
  then: RouteStep | null; // the one after (for "Then turn right")
  currentStreet: string; // road the rider is on now
};

export function prepareRoute(coordinates: [number, number][], steps: RouteStep[]): Prepared {
  const lat0 = coordinates[0]?.[1] ?? 0;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110_540;
  const toXY = (c: Coords) => ({ x: c.longitude * kx, y: c.latitude * ky });
  const pts = coordinates.map(([longitude, latitude]) => toXY({ latitude, longitude }));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = cum[cum.length - 1] ?? 0;

  // Steps come in route order: search forward from the previous one so a route
  // that passes the same junction twice puts each step in the right place.
  const stepAlong: number[] = [];
  let from = 0;
  for (const s of steps) {
    const hit = project(pts, cum, toXY({ longitude: s.location[0], latitude: s.location[1] }), from);
    stepAlong.push(hit.along);
    from = hit.segment;
  }
  return { pts, cum, total, stepAlong, toXY };
}

// Closest point on the route to p, searching segments from `fromSegment` on.
function project(pts: Prepared['pts'], cum: number[], p: { x: number; y: number }, fromSegment = 0) {
  let best = { dist: Infinity, along: 0, segment: fromSegment };
  for (let i = Math.max(0, fromSegment); i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const qx = a.x + t * dx;
    const qy = a.y + t * dy;
    const dist = Math.hypot(p.x - qx, p.y - qy);
    if (dist < best.dist) best = { dist, along: cum[i] + t * Math.sqrt(len2), segment: i };
  }
  return best;
}

export function navigate(route: Prepared, steps: RouteStep[], position: Coords): NavState {
  const hit = project(route.pts, route.cum, route.toXY(position));
  const along = hit.along;
  // The next manoeuvre is the first one more than 10 m ahead of us. Near the end,
  // keep showing "Arriving" rather than nothing.
  let i = route.stepAlong.findIndex((s) => s > along + 10);
  if (i === -1) i = steps[steps.length - 1]?.type === 'arrive' ? steps.length - 1 : steps.length;
  const next = steps[i] ?? null;
  // The road we're on: the street of the last manoeuvre behind us (skipping unnamed ones).
  let currentStreet = '';
  for (let k = i - 1; k >= 0 && !currentStreet; k--) currentStreet = steps[k].street;
  return {
    alongM: along,
    remainingM: Math.max(0, route.total - along),
    offRouteM: hit.dist,
    next,
    nextInM: next ? Math.max(0, route.stepAlong[i] - along) : null,
    then: steps[i + 1] ?? null,
    currentStreet,
  };
}

// The part of the route already ridden and the part still ahead, for drawing them differently.
export function splitRoute(coordinates: [number, number][], route: Prepared, alongM: number): { done: Coords[]; ahead: Coords[] } {
  const toLatLng = ([longitude, latitude]: [number, number]) => ({ latitude, longitude });
  let i = route.cum.findIndex((d) => d > alongM);
  if (i <= 0) return i === 0 ? { done: [], ahead: coordinates.map(toLatLng) } : { done: coordinates.map(toLatLng), ahead: [] };
  const a = coordinates[i - 1];
  const b = coordinates[i];
  const t = (alongM - route.cum[i - 1]) / (route.cum[i] - route.cum[i - 1] || 1);
  const cut: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { done: [...coordinates.slice(0, i), cut].map(toLatLng), ahead: [cut, ...coordinates.slice(i)].map(toLatLng) };
}

// Arrow direction for a manoeuvre, in degrees (0 = straight up).
export function maneuverAngle(step: RouteStep): number | 'arrive' | 'roundabout' | 'uturn' {
  if (step.type === 'arrive') return 'arrive';
  if (step.type === 'roundabout' || step.type === 'rotary' || step.type === 'roundabout turn') return 'roundabout';
  switch (step.modifier) {
    case 'uturn':
      return 'uturn';
    case 'sharp right':
      return 135;
    case 'right':
      return 90;
    case 'slight right':
      return 40;
    case 'slight left':
      return -40;
    case 'left':
      return -90;
    case 'sharp left':
      return -135;
    default:
      return 0;
  }
}

export function formatDistance(m: number): string {
  if (m < 50) return `${Math.round(m / 5) * 5} m`;
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
