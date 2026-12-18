import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { z } from 'zod';
import { config } from './config.js';
import { pool } from './db.js';
import { ApiError, getRoute, searchPlaces } from './mapbox.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Log each request: method, path, status, time taken.
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`));
  next();
});

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const placeSchema = z.object({ name: z.string().trim().min(1).max(200), latitude, longitude });

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, `Invalid ${issue.path.join('.') || 'request'}: ${issue.message}`);
  }
  return result.data;
}

// Health check: the app (or you, in a browser) can check the server and database are up.
app.get('/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true, mapbox: Boolean(config.mapboxToken) });
});

// GET /places?q=pune&lat=18.5&lng=73.8 → place suggestions, nearest first when lat/lng given.
app.get('/places', async (req, res) => {
  const query = parse(
    z.object({
      q: z.string().trim().min(2).max(200),
      lat: z.coerce.number().pipe(latitude).optional(),
      lng: z.coerce.number().pipe(longitude).optional(),
    }),
    req.query,
  );
  const near = query.lat != null && query.lng != null ? { latitude: query.lat, longitude: query.lng } : undefined;
  res.json({ places: await searchPlaces(query.q, near) });
});

// POST /trips { name, source, destination } → looks up the route, saves the trip, returns it.
app.post('/trips', async (req, res) => {
  const body = parse(
    z.object({ name: z.string().trim().min(1).max(100), source: placeSchema, destination: placeSchema }),
    req.body,
  );
  const route = await getRoute(
    [body.source.longitude, body.source.latitude],
    [body.destination.longitude, body.destination.latitude],
  );

  const { rows } = await pool.query(
    `INSERT INTO trips (name, source, destination, route, distance_m, duration_s)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [body.name, body.source, body.destination, route.geometry, route.distance_m, route.duration_s],
  );
  res.status(201).json({ trip: rows[0] });
});

// GET /trips/:id → one trip, with its route.
app.get('/trips/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { rows } = await pool.query('SELECT * FROM trips WHERE id = $1', [id]);
  if (rows.length === 0) throw new ApiError(404, 'Trip not found.');
  res.json({ trip: rows[0] });
});

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

// Errors from any route end up here (Express 5 forwards rejected promises).
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: 'Request body is not valid JSON.' });
    return;
  }
  console.error(err);
  const dbDown = (err as { code?: string })?.code === 'ECONNREFUSED';
  res.status(500).json({ error: dbDown ? 'Database is not running (npm run db:up).' : 'Something went wrong on the server.' });
});

// Listen on all network interfaces so a phone on the same Wi-Fi can connect.
app.listen(config.port, '0.0.0.0', () => {
  console.log(`RideSync server on http://localhost:${config.port}`);
  if (!config.mapboxToken) console.log('MAPBOX_TOKEN is not set: place search and routes will return 503.');
});
