import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireUser } from './auth.js';
import { pool } from './db.js';
import { ApiError, parse } from './errors.js';
import { getRoute } from './mapbox.js';
import { notifyMemberJoined } from './realtime.js';

export const trips = Router();
trips.use(requireUser);

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const placeSchema = z.object({ name: z.string().trim().min(1).max(200), latitude, longitude });

// Columns sent to the app (route_geom is for PostGIS queries, not the app).
const TRIP_COLUMNS = `id, join_code, name, creator_id, leader_id, source, destination, route, steps,
  route_version, distance_m, duration_s, status, created_at`;

// Join codes avoid look-alike characters (0/O, 1/I/L) so they're easy to read out.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newJoinCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

export async function isMember(tripId: string, userId: string): Promise<boolean> {
  const { rowCount } = await pool.query('SELECT 1 FROM members WHERE trip_id = $1 AND user_id = $2', [tripId, userId]);
  return (rowCount ?? 0) > 0;
}

async function loadTrip(tripId: string) {
  const { rows } = await pool.query(`SELECT ${TRIP_COLUMNS} FROM trips WHERE id = $1`, [tripId]);
  if (rows.length === 0) throw new ApiError(404, 'Trip not found.');
  const members = await pool.query(
    `SELECT u.id, u.name, u.avatar_url, m.joined_at, m.last_seen
       FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.trip_id = $1
      ORDER BY m.joined_at`,
    [tripId],
  );
  return { trip: rows[0], members: members.rows };
}

// GET /trips: the rides this person is on, newest first, for the Home screen.
// Leaves out the route line, which can be thousands of points.
trips.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT t.id, t.join_code, t.name, t.leader_id, t.source, t.destination, t.distance_m, t.duration_s, t.created_at,
            (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'avatar_url', u.avatar_url) ORDER BY m.joined_at)
               FROM members m JOIN users u ON u.id = m.user_id WHERE m.trip_id = t.id) AS members
       FROM trips t JOIN members mine ON mine.trip_id = t.id AND mine.user_id = $1
      ORDER BY t.created_at DESC
      LIMIT 50`,
    [currentUser(req).id],
  );
  res.json({ trips: rows });
});

// POST /trips { name, source, destination }: look up the route, save the trip,
// and make the creator its leader and first member.
trips.post('/', async (req, res) => {
  const user = currentUser(req);
  const body = parse(
    z.object({ name: z.string().trim().min(1).max(100), source: placeSchema, destination: placeSchema }),
    req.body,
  );
  const route = await getRoute(
    [body.source.longitude, body.source.latitude],
    [body.destination.longitude, body.destination.latitude],
  );

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let tripId: string | null = null;
    // Retry in the very unlikely case the random join code is already taken.
    for (let attempt = 0; attempt < 5 && !tripId; attempt++) {
      try {
        await client.query('SAVEPOINT code_attempt');
        const { rows } = await client.query(
          `INSERT INTO trips (join_code, name, creator_id, leader_id, source, destination, route, route_geom, steps, distance_m, duration_s)
           VALUES ($1, $2, $3, $3, $4, $5, $6::jsonb, ST_GeomFromGeoJSON($6::jsonb::text)::geography, $7::jsonb, $8, $9)
           RETURNING id`,
          [newJoinCode(), body.name, user.id, body.source, body.destination, route.geometry, JSON.stringify(route.steps), route.distance_m, route.duration_s],
        );
        tripId = rows[0].id;
      } catch (e) {
        if ((e as { code?: string }).code !== '23505') throw e; // 23505 = unique violation
        await client.query('ROLLBACK TO SAVEPOINT code_attempt');
      }
    }
    if (!tripId) throw new ApiError(500, 'Could not create a join code. Try again.');
    await client.query('INSERT INTO members (trip_id, user_id) VALUES ($1, $2)', [tripId, user.id]);
    await client.query('COMMIT');
    res.status(201).json(await loadTrip(tripId));
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

// POST /trips/join { code }: join a trip with its 6-letter code.
trips.post('/join', async (req, res) => {
  const user = currentUser(req);
  const { code } = parse(z.object({ code: z.string().trim().toUpperCase().length(6) }), req.body);
  const { rows } = await pool.query('SELECT id FROM trips WHERE join_code = $1', [code]);
  if (rows.length === 0) throw new ApiError(404, 'No trip with that code. Check the letters and try again.');
  const tripId: string = rows[0].id;

  const inserted = await pool.query(
    'INSERT INTO members (trip_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [tripId, user.id],
  );
  if ((inserted.rowCount ?? 0) > 0) notifyMemberJoined(tripId, user);
  res.json(await loadTrip(tripId));
});

// GET /trips/:id: the trip, its route and its members. Members only: it reveals where people are going.
trips.get('/:id', async (req, res) => {
  const user = currentUser(req);
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const data = await loadTrip(id);
  if (!(await isMember(id, user.id))) throw new ApiError(403, 'Join this trip with its code to see it.');
  res.json(data);
});
