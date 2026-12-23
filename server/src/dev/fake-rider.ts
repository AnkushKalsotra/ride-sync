// A pretend rider for testing with one phone: joins a trip by code and rides
// along its route, sending live positions like a real phone would.
//
//   npm run fake-rider -- <JOIN CODE> [name] [speed km/h] [start % along route] [break after min] [break for min] [repeat]
//   npm run fake-rider -- K7PQ2M "Rahul" 30 0
//   npm run fake-rider -- K7PQ2M "Priya" 30 0 3 4     (pulls over after 3 min, for 4 min: tests stopped alerts)
//   npm run fake-rider -- K7PQ2M "Neha" 30 0 2 3 repeat (rides 2 min, stops 3 min, again and again)
//
// Ctrl+C to stop. The rider is then deleted from the server, so test riders don't pile up.

import { io, type Socket } from 'socket.io-client';

const [code, name = 'Test rider', kmh = '25', startPct = '0', breakAfterMin, breakForMin, repeat] = process.argv.slice(2);
if (!code) {
  console.error('Usage: npm run fake-rider -- <JOIN CODE> [name] [speed km/h] [start % along route]');
  process.exit(1);
}

const BASE = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;
const SEND_EVERY_MS = 2000;

async function api<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `${path} failed (${res.status})`);
  return body as T;
}

// Distance in metres between two [lng, lat] points (haversine).
function metres([lng1, lat1]: number[], [lng2, lat2]: number[]): number {
  const r = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

// Compass bearing in degrees from a to b.
function bearing([lng1, lat1]: number[], [lng2, lat2]: number[]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

let cleanUp: () => Promise<void> = async () => {}; // set once the rider exists
let stopping = false;

async function stop(exitCode: number) {
  if (stopping) return; // npm and the terminal can both pass on the same Ctrl+C
  stopping = true;
  await cleanUp();
  process.exit(exitCode);
}

async function main() {
  const { token, user } = await api<{ token: string; user: { id: string; name: string } }>('/users', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  let socket: Socket | undefined;
  cleanUp = async () => {
    socket?.close();
    try {
      await api('/me', { method: 'DELETE', token, signal: AbortSignal.timeout(10_000) });
      console.log(`\nRemoved ${user.name} from the server.`);
    } catch (e) {
      console.error(`\nCould not remove ${user.name} from the server:`, e instanceof Error ? e.message : e);
    }
  };
  const { trip } = await api<{ trip: { id: string; name: string; route: { coordinates: number[][] } } }>(
    '/trips/join',
    { method: 'POST', token, body: JSON.stringify({ code }) },
  );
  console.log(`${user.name} joined "${trip.name}"`);

  const line = trip.route.coordinates;
  const segments = line.slice(1).map((p, i) => metres(line[i], p));
  const total = segments.reduce((a, b) => a + b, 0);
  const speed = (Number(kmh) * 1000) / 3600; // m/s
  let travelled = (Math.min(100, Math.max(0, Number(startPct))) / 100) * total;
  const startedAt = Date.now();
  const rideMs = breakAfterMin ? Number(breakAfterMin) * 60_000 : Infinity;
  const restMs = Number(breakForMin ?? 0) * 60_000;
  // Rides for rideMs, rests for restMs: once, or over and over with "repeat".
  const onBreak = () => {
    const t = Date.now() - startedAt;
    if (!(rideMs < Infinity) || restMs <= 0) return false;
    const inCycle = repeat ? t % (rideMs + restMs) : t;
    return inCycle >= rideMs && inCycle < rideMs + restMs;
  };

  // The point `d` metres along the route, and the direction of travel there.
  function pointAt(d: number) {
    let i = 0;
    while (i < segments.length - 1 && d > segments[i]) d -= segments[i++];
    const t = segments[i] ? Math.min(1, d / segments[i]) : 0;
    const [a, b] = [line[i], line[i + 1] ?? line[i]];
    return { lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, heading: bearing(a, b) };
  }

  const live = (socket = io(BASE, { auth: { token }, transports: ['websocket'] }));
  let timer: NodeJS.Timeout | undefined;

  live.on('connect', () => {
    live.emit('trip:join', trip.id, (reply: { ok: boolean; error?: string }) => {
      if (!reply.ok) {
        console.error(reply.error);
        void stop(1);
        return;
      }
      console.log(`Riding at ${kmh} km/h along ${(total / 1000).toFixed(1)} km. Ctrl+C to stop.`);
      clearInterval(timer);
      timer = setInterval(() => {
        const resting = onBreak();
        if (!resting) travelled = Math.min(total, travelled + speed * (SEND_EVERY_MS / 1000));
        const p = pointAt(travelled);
        const done = travelled >= total;
        live.emit('location:update', {
          latitude: p.lat,
          longitude: p.lng,
          speed: done || resting ? 0 : speed,
          heading: p.heading,
          accuracy: 5,
          at: Date.now(),
        });
        process.stdout.write(`\r${(travelled / 1000).toFixed(2)} / ${(total / 1000).toFixed(1)} km   `);
        if (done) process.stdout.write('(arrived, waiting) ');
        else if (resting) process.stdout.write('(on a break) ');
      }, SEND_EVERY_MS);
    });
  });
  live.on('connect_error', (e) => console.error('\nSocket error:', e.message));
}

// Ctrl+C, kill, and closing the terminal window.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => void stop(0));

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  void stop(1);
});
