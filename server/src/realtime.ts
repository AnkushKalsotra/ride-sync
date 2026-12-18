import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { userFromToken, type User } from './auth.js';
import { pool } from './db.js';
import { isMember } from './trips.js';

// Live locations over Socket.IO.
//
// Each trip is a "room". A phone joins its trip's room, sends its position every
// few seconds, and the server passes it on to everyone else in the room.
// Positions are kept in memory only (they change every second); the database
// gets members.last_seen, at most every 30 s per rider.

export type RiderPosition = {
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  speed: number | null; // m/s
  heading: number | null; // degrees
  accuracy: number | null; // metres
  at: number; // ms timestamp of the fix
  online: boolean;
};

type SocketData = { user: User; tripId: string | null };
type RideSocket = Socket<any, any, any, SocketData>;

const positions = new Map<string, Map<string, RiderPosition>>(); // tripId → userId → position
const lastSeenWrite = new Map<string, number>(); // `${tripId}:${userId}` → ms
const MIN_UPDATE_GAP_MS = 1000; // ignore updates faster than one a second
const LAST_SEEN_EVERY_MS = 30_000;

let io: Server | null = null;
const room = (tripId: string) => `trip:${tripId}`;

const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speed: z.number().nullable().optional(),
  heading: z.number().nullable().optional(),
  accuracy: z.number().nullable().optional(),
  at: z.number().optional(),
});

// Called by the HTTP join route so riders already on the map see the newcomer.
export function notifyMemberJoined(tripId: string, user: User) {
  io?.to(room(tripId)).emit('member:joined', { id: user.id, name: user.name });
}

export function attachRealtime(httpServer: HttpServer) {
  io = new Server(httpServer, { cors: { origin: '*' } });

  // Every connection must carry a valid rider token.
  io.use(async (socket: RideSocket, next) => {
    const user = await userFromToken(socket.handshake.auth?.token).catch(() => null);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    socket.data.tripId = null;
    next();
  });

  io.on('connection', (socket: RideSocket) => {
    const { user } = socket.data;

    // trip:join (tripId, ack) → ack({ ok, riders }) with everyone's latest position.
    socket.on('trip:join', async (tripId: unknown, ack?: (reply: unknown) => void) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const parsed = z.uuid().safeParse(tripId);
      if (!parsed.success) return reply({ ok: false, error: 'Invalid trip.' });
      if (!(await isMember(parsed.data, user.id).catch(() => false))) {
        return reply({ ok: false, error: 'Not a member of this trip.' });
      }

      if (socket.data.tripId && socket.data.tripId !== parsed.data) await leaveTrip(socket);
      socket.data.tripId = parsed.data;
      await socket.join(room(parsed.data));

      const riders = positions.get(parsed.data);
      const mine = riders?.get(user.id);
      if (mine && !mine.online) {
        mine.online = true;
        socket.to(room(parsed.data)).emit('rider:location', mine);
      }
      reply({ ok: true, riders: riders ? [...riders.values()] : [] });
    });

    // location:update ({ latitude, longitude, speed, heading, accuracy, at })
    socket.on('location:update', (payload: unknown) => {
      const tripId = socket.data.tripId;
      if (!tripId) return;
      const parsed = locationSchema.safeParse(payload);
      if (!parsed.success) return;

      let riders = positions.get(tripId);
      if (!riders) positions.set(tripId, (riders = new Map()));
      const now = Date.now();
      const previous = riders.get(user.id);
      if (previous?.online && now - previous.at < MIN_UPDATE_GAP_MS) return;

      const position: RiderPosition = {
        userId: user.id,
        name: user.name,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        speed: parsed.data.speed ?? null,
        heading: parsed.data.heading ?? null,
        accuracy: parsed.data.accuracy ?? null,
        at: now, // server time, so phones with wrong clocks don't break "last seen"
        online: true,
      };
      riders.set(user.id, position);
      socket.to(room(tripId)).emit('rider:location', position);

      const key = `${tripId}:${user.id}`;
      if (now - (lastSeenWrite.get(key) ?? 0) > LAST_SEEN_EVERY_MS) {
        lastSeenWrite.set(key, now);
        pool
          .query('UPDATE members SET last_seen = now() WHERE trip_id = $1 AND user_id = $2', [tripId, user.id])
          .catch((e) => console.error('last_seen update failed', e));
      }
    });

    socket.on('trip:leave', () => leaveTrip(socket));
    socket.on('disconnect', () => markOfflineIfGone(socket));
  });
}

async function leaveTrip(socket: RideSocket) {
  const tripId = socket.data.tripId;
  if (!tripId) return;
  await socket.leave(room(tripId));
  socket.data.tripId = null;
  await markOfflineIfGone(socket, tripId);
}

// A rider can have more than one connection (two phones, a quick reconnect).
// Only mark them offline when none of their connections is still in the room.
async function markOfflineIfGone(socket: RideSocket, tripId = socket.data.tripId) {
  if (!tripId || !io) return;
  const { user } = socket.data;
  const stillHere = (await io.in(room(tripId)).fetchSockets()).some(
    (s) => s.id !== socket.id && (s.data as SocketData).user?.id === user.id,
  );
  if (stillHere) return;
  const position = positions.get(tripId)?.get(user.id);
  if (position) position.online = false;
  io.to(room(tripId)).emit('rider:offline', { userId: user.id });
}
