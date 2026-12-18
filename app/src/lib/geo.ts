export type Coords = { latitude: number; longitude: number };

const toRad = (d: number) => (d * Math.PI) / 180;

// Distance in metres between two points (haversine formula).
export function metresBetween(a: Coords, b: Coords): number {
  const r = 6371000;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

// Compass direction from a to b, in degrees (0 = north, 90 = east).
export function bearingBetween(a: Coords, b: Coords): number {
  const y = Math.sin(toRad(b.longitude - a.longitude)) * Math.cos(toRad(b.latitude));
  const x =
    Math.cos(toRad(a.latitude)) * Math.sin(toRad(b.latitude)) -
    Math.sin(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.cos(toRad(b.longitude - a.longitude));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Riders closer together than `thresholdM` are drawn as one group (a stack of
// bikes with a count), so bikes at the same spot don't hide each other.
// Greedy: each rider joins the first group whose centre is close enough.
export function groupByDistance<T extends Coords>(items: T[], thresholdM: number): { centre: Coords; items: T[] }[] {
  const groups: { centre: Coords; items: T[] }[] = [];
  for (const item of items) {
    const group = groups.find((g) => metresBetween(g.centre, item) <= thresholdM);
    if (group) {
      group.items.push(item);
      const n = group.items.length;
      group.centre = {
        latitude: group.centre.latitude + (item.latitude - group.centre.latitude) / n,
        longitude: group.centre.longitude + (item.longitude - group.centre.longitude) / n,
      };
    } else {
      groups.push({ centre: { latitude: item.latitude, longitude: item.longitude }, items: [item] });
    }
  }
  return groups;
}

// "just now", "45 s ago", "3 min ago", "2 h ago"
export function timeAgo(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

// The point `distanceM` metres from `from`, in compass direction `bearingDeg`.
export function offsetMetres(from: Coords, bearingDeg: number, distanceM: number): Coords {
  const r = 6371000;
  const d = distanceM / r;
  const b = toRad(bearingDeg);
  const lat1 = toRad(from.latitude);
  const lng1 = toRad(from.longitude);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { latitude: (lat2 * 180) / Math.PI, longitude: (lng2 * 180) / Math.PI };
}
