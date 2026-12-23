import { createHash, randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pool } from './db.js';
import { ApiError } from './errors.js';

// Lightweight identity until real login exists: a rider picks a name, the server
// hands back a random token, and the phone sends it on every request.
// Only the token's hash is stored.

export type User = { id: string; name: string };

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createUser(name: string): Promise<{ user: User; token: string }> {
  const token = randomBytes(32).toString('base64url');
  const { rows } = await pool.query<User>(
    'INSERT INTO users (name, token_hash) VALUES ($1, $2) RETURNING id, name',
    [name, hash(token)],
  );
  return { user: rows[0], token };
}

// Deletes the user and their trip memberships. Refused while a trip they created or lead exists.
export async function deleteUser(id: string) {
  try {
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
  } catch (e) {
    if ((e as { code?: string }).code === '23503') {
      throw new ApiError(409, "You created or lead a trip, so your account can't be deleted.");
    }
    throw e;
  }
}

export async function userFromToken(token: unknown): Promise<User | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const { rows } = await pool.query<User>('SELECT id, name FROM users WHERE token_hash = $1', [hash(token)]);
  return rows[0] ?? null;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
}

// Express middleware: reads "Authorization: Bearer <token>" and sets req.user.
export async function requireUser(req: Request, _res: Response, next: NextFunction) {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const user = await userFromToken(token);
  if (!user) throw new ApiError(401, 'Not signed in. Enter your name on the Home screen.');
  req.user = user;
  next();
}

export function currentUser(req: Request): User {
  if (!req.user) throw new ApiError(401, 'Not signed in.');
  return req.user;
}
