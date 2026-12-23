-- The database schema. Safe to run again: everything is IF NOT EXISTS.
-- Docker runs it when the local volume is first created; for any other
-- database (e.g. hosted Neon) run: npm run db:migrate
-- To start over locally: npm run db:down -- -v && npm run db:up  (deletes all data)

CREATE EXTENSION IF NOT EXISTS postgis;

-- A rider. No passwords yet: the phone keeps a random token, and the server
-- stores only its SHA-256 hash, so a database leak doesn't expose tokens.
CREATE TABLE IF NOT EXISTS users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trips (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  join_code     text NOT NULL UNIQUE,           -- 6 letters/digits, shared with friends
  name          text NOT NULL,
  creator_id    uuid NOT NULL REFERENCES users(id),
  leader_id     uuid NOT NULL REFERENCES users(id),  -- creator by default
  source        jsonb NOT NULL,                 -- { name, latitude, longitude }
  destination   jsonb NOT NULL,                 -- { name, latitude, longitude }
  route         jsonb NOT NULL,                 -- GeoJSON LineString from Mapbox Directions
  route_geom    geography(LineString, 4326) NOT NULL,  -- the same line, for PostGIS queries
  steps         jsonb NOT NULL DEFAULT '[]',    -- turn-by-turn instructions from Mapbox
  route_version integer NOT NULL DEFAULT 1,
  distance_m    double precision NOT NULL,
  duration_s    double precision NOT NULL,
  status        text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'ended')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- Added after the first databases were made.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS steps jsonb NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS trips_route_geom_idx ON trips USING gist (route_geom);

CREATE TABLE IF NOT EXISTS members (
  trip_id    uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at  timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz,                       -- last location update received
  PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user_idx ON members (user_id);

-- Accounts (added later): Google sign-in, and one session per phone.
ALTER TABLE users ALTER COLUMN token_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub text UNIQUE;  -- Google's id for the person
ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,                  -- sha256 of the phone's token
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
