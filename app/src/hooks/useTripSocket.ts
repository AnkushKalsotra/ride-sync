import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { baseUrl } from '@/lib/api';

// Live positions of everyone on a trip, over Socket.IO (see server/src/realtime.ts).

export type RiderPosition = {
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  speed: number | null; // m/s
  heading: number | null; // degrees
  accuracy: number | null;
  at: number; // ms, server time of the last update
  online: boolean;
  stoppedSince: number | null; // ms: stopped (not moving) since then; null while riding
};

// Stop alerts from the server: someone pulled over for 2+ minutes, or rode on again.
export type RiderEvent =
  | { kind: 'stopped'; userId: string; name: string; since: number }
  | { kind: 'moving'; userId: string; name: string; stoppedForMs: number };

export type MyPosition = {
  latitude: number;
  longitude: number;
  speed: number | null;
  heading: number | null;
  accuracy: number | null;
};

const SEND_EVERY_MS = 2000; // how often this phone shares its position

export function useTripSocket(opts: {
  tripId: string | undefined;
  token: string | null;
  myUserId: string | undefined;
  me: MyPosition | null;
  onMemberJoined?: () => void;
  onRiderEvent?: (event: RiderEvent) => void;
}) {
  const { tripId, token, myUserId, me, onMemberJoined, onRiderEvent } = opts;
  const [riders, setRiders] = useState<Map<string, RiderPosition>>(new Map());
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const joinedRef = useRef(false);
  const lastSentRef = useRef(0);
  const onMemberJoinedRef = useRef(onMemberJoined);
  const onRiderEventRef = useRef(onRiderEvent);
  useEffect(() => {
    onMemberJoinedRef.current = onMemberJoined;
    onRiderEventRef.current = onRiderEvent;
  }, [onMemberJoined, onRiderEvent]);

  // Connect while the screen is open; Socket.IO reconnects by itself after network drops.
  useEffect(() => {
    if (!tripId || !token) return;
    const socket = io(baseUrl(), { auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;

    const upsert = (p: RiderPosition) =>
      setRiders((prev) => {
        if (p.userId === myUserId) return prev; // our own position is drawn from GPS directly
        const next = new Map(prev);
        next.set(p.userId, p);
        return next;
      });

    socket.on('connect', () => {
      setConnected(true);
      // (Re)join the trip's room after every (re)connect.
      socket.emit('trip:join', tripId, (reply: { ok: boolean; riders?: RiderPosition[] }) => {
        joinedRef.current = reply.ok;
        lastSentRef.current = 0; // send our position straight away
        if (reply.ok && reply.riders) {
          setRiders(new Map(reply.riders.filter((r) => r.userId !== myUserId).map((r) => [r.userId, r])));
        }
      });
    });
    socket.on('disconnect', () => {
      setConnected(false);
      joinedRef.current = false;
    });
    socket.on('rider:location', upsert);
    socket.on('rider:offline', ({ userId }: { userId: string }) =>
      setRiders((prev) => {
        const r = prev.get(userId);
        if (!r) return prev;
        const next = new Map(prev);
        next.set(userId, { ...r, online: false });
        return next;
      }),
    );
    socket.on('member:joined', () => onMemberJoinedRef.current?.());
    socket.on('rider:stopped', (p: RiderPosition) => {
      if (p.userId === myUserId) return; // others get told; we know we've stopped
      upsert(p);
      onRiderEventRef.current?.({ kind: 'stopped', userId: p.userId, name: p.name, since: p.stoppedSince ?? Date.now() });
    });
    socket.on('rider:moving', (e: { userId: string; name: string; stoppedForMs: number }) => {
      if (e.userId === myUserId) return;
      setRiders((prev) => {
        const r = prev.get(e.userId);
        if (!r) return prev;
        const next = new Map(prev);
        next.set(e.userId, { ...r, stoppedSince: null });
        return next;
      });
      onRiderEventRef.current?.({ kind: 'moving', ...e });
    });

    return () => {
      socket.emit('trip:leave');
      socket.close();
      socketRef.current = null;
      joinedRef.current = false;
    };
  }, [tripId, token, myUserId]);

  // Share our position, at most every SEND_EVERY_MS.
  useEffect(() => {
    if (!me || !joinedRef.current || !socketRef.current) return;
    const now = Date.now();
    if (now - lastSentRef.current < SEND_EVERY_MS) return;
    lastSentRef.current = now;
    socketRef.current.emit('location:update', { ...me, at: now });
  }, [me, connected]);

  return { riders: [...riders.values()], connected };
}
