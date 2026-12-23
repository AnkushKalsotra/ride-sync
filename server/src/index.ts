import { createServer } from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { z } from 'zod';
import { bearerToken, createUser, currentUser, deleteUser, endSession, renameUser, requireUser } from './auth.js';
import { config } from './config.js';
import { pool } from './db.js';
import { ApiError, parse } from './errors.js';
import { google } from './google.js';
import { searchPlaces } from './mapbox.js';
import { pages } from './pages.js';
import { attachRealtime, forgetRider } from './realtime.js';
import { trips } from './trips.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Log each request: method, path, status, time taken.
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => console.log(`${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${Date.now() - start}ms`));
  next();
});

// Health check: the app (or you, in a browser) can check the server and database are up.
app.get('/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true, mapbox: Boolean(config.mapboxToken) });
});

const nameSchema = z.object({ name: z.string().trim().min(1).max(40) });

app.use('/auth/google', google);
app.use(pages);

// POST /users { name } → { user, token }. The phone stores the token and sends it from then on.
app.post('/users', async (req, res) => {
  const { name } = parse(nameSchema, req.body);
  res.status(201).json(await createUser(name));
});

// GET /me → the rider the token belongs to (lets the app check its saved token still works).
app.get('/me', requireUser, (req, res) => {
  res.json({ user: currentUser(req) });
});

// PATCH /me { name } → change the name other riders see.
app.patch('/me', requireUser, async (req, res) => {
  const { name } = parse(nameSchema, req.body);
  res.json({ user: await renameUser(currentUser(req).id, name) });
});

// DELETE /session → sign out this phone.
app.delete('/session', requireUser, async (req, res) => {
  await endSession(bearerToken(req)!);
  res.status(204).end();
});

// DELETE /me → removes the rider and takes them off their trips (test riders clean up with this).
app.delete('/me', requireUser, async (req, res) => {
  const { id } = currentUser(req);
  await deleteUser(id);
  await forgetRider(id);
  res.status(204).end();
});

// GET /places?q=pune&lat=18.5&lng=73.8 → place suggestions, nearest first when lat/lng given.
app.get('/places', requireUser, async (req, res) => {
  const query = parse(
    z.object({
      q: z.string().trim().min(2).max(200),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
    }),
    req.query,
  );
  const near = query.lat != null && query.lng != null ? { latitude: query.lat, longitude: query.lng } : undefined;
  res.json({ places: await searchPlaces(query.q, near) });
});

app.use('/trips', trips);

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

// One HTTP server for both the REST API and Socket.IO.
const server = createServer(app);
attachRealtime(server);

// Listen on all network interfaces so a phone on the same Wi-Fi can connect.
server.listen(config.port, '0.0.0.0', () => {
  console.log(`RideSync server on http://localhost:${config.port}`);
  if (!config.mapboxToken) console.log('MAPBOX_TOKEN is not set: place search and routes will return 503.');
});
