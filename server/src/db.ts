import pg from 'pg';
import { config } from './config.js';

// One shared connection pool for the whole server.
export const pool = new pg.Pool({ connectionString: config.databaseUrl });
