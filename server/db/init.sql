-- Runs once, when the database volume is first created.
-- To start over: npm run db:down -- -v && npm run db:up

CREATE TABLE trips (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  creator_id    uuid,                      -- set once auth exists (week 1 has no login)
  leader_id     uuid,                      -- creator by default, once auth exists
  source        jsonb NOT NULL,            -- { name, latitude, longitude }
  destination   jsonb NOT NULL,            -- { name, latitude, longitude }
  route         jsonb NOT NULL,            -- GeoJSON LineString from Mapbox Directions
  route_version integer NOT NULL DEFAULT 1,
  distance_m    double precision NOT NULL,
  duration_s    double precision NOT NULL,
  status        text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'ended')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- members(trip_id, user_id, joined_at, last_seen) arrives in week 2 with join-by-link.
