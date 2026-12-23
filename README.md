# RideSync

A group bike-ride app: live locations on a shared route, group voice, and safety alerts.

## Layout

- `app/`: Expo (React Native, TypeScript) mobile app, screens in `app/src/app/`
- `server/`: Node + Express + TypeScript API, Postgres in Docker

## First-time setup

Needs Node (LTS), Docker, and the Expo Go app on your phone. The phone and computer must be on the same Wi-Fi.

1. Get a Mapbox token: sign up at mapbox.com, open your account page, and copy the default public token (starts with `pk.`).
2. Put it in `server/.env` (copied from `server/.env.example`, never committed):
   ```
   MAPBOX_TOKEN=pk.your-token-here
   ```
3. Install packages:
   ```bash
   cd server && npm install
   cd ../app && npm install
   ```

## Bikes and navigation view

The app runs in Expo Go. Bikes on the map are pre-rendered 3D sprites:
`app/scripts/models/*.glb` (our own low-poly models, one per rider colour) are rendered from
16 directions into `app/assets/bikes/*.png`, and the map picks the sprite matching each bike's
direction relative to the camera. To change the bikes:

```bash
cd app
node scripts/generate-bike-models.mjs   # rebuild the 3D models
node scripts/render-bike-sprites.mjs    # re-render the sprites (+ src/lib/bikeSprites.ts)
```

Ride view = navigation mode: dark map, camera behind your bike, next-turn banner (turn steps
come from Mapbox Directions and are saved with the trip), street name, speed, distance left, arrival time.

## Run it

One command, from the project root:

```bash
./dev.sh            # database + backend + app; Ctrl+C stops backend and app
./dev.sh --clear    # same, clearing Metro's cache (after installing packages)
./dev.sh --tunnel   # same, with an Expo tunnel
./dev.sh stop-db    # stop the database container
```

Or by hand, in three terminals:

```bash
# 1. Database (Postgres on port 5433)
cd server && npm run db:up

# 2. API server (port 3000, restarts when you save)
cd server && npm run dev

# 3. App
cd app && npx expo start
```

Open the project in Expo Go. The app finds the server on the same computer as Metro, port 3000.
If you use `npx expo start --tunnel`, the phone can't reach the server that way: set
`EXPO_PUBLIC_API_URL=http://<computer's IP>:3000` in `app/.env` and restart Metro.

Check the server: open http://localhost:3000/health. `"mapbox": false` means the token is missing.

## API

| Method | Path | What it does |
|---|---|---|
| GET | `/health` | Server and database are up; whether a Mapbox token is set |
| GET | `/places?q=pune&lat=18.5&lng=73.8` | Place suggestions (Mapbox Geocoding), nearest first |
| POST | `/trips` | `{ name, source, destination }`: looks up the route (Mapbox Directions), saves the trip |
| GET | `/trips/:id` | One trip with its route |

Routes use `mapbox/driving` (right for motorbikes). For bicycles set `ROUTE_PROFILE=mapbox/cycling` in `server/.env`.

Sign-in: `POST /auth/google/start`, `GET /auth/google/callback`, `POST /auth/google/finish` (Google),
`POST /users` (guest), `GET`/`PATCH`/`DELETE /me`, `DELETE /session` (sign out). `GET /trips` lists your rides.
`GET /j/<code>` is the web page an invite link opens.

## Sign in with Google

The server does the sign-in ([server/src/google.ts](server/src/google.ts)), so it works in Expo Go. Without the
settings below the app still works; "Continue with Google" says it isn't set up and people can use it as a guest.

1. On console.cloud.google.com create a project, then set up **Google Auth Platform**: External audience,
   scopes `openid`, `email`, `profile`. Click **Publish app**, or only the test users you list can sign in.
2. **Clients → Create client → Web application**, with the redirect URI
   `https://ride-sync-ixy1.onrender.com/auth/google/callback`
   (and `http://localhost:3000/auth/google/callback` for a browser on this computer).
3. Put the client's ID and secret in Render → Environment as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## Design

Colours, type and shared parts live in `app/src/lib/theme.ts` and `app/src/components/ui.tsx`.
App icons are drawn by `app/scripts/art/make-icons.sh`.

## Database

- Look inside: `docker compose exec db psql -U ridesync` (in `server/`), then `select * from trips;`
- Schema: `server/db/init.sql`. Docker runs it when the database is first created, and
  `npm run db:migrate` (in `server/`) applies it to any database. It is safe to run again.
  To start over locally: `npm run db:down -- -v && npm run db:up` (deletes all data).

## Put it online (so friends can ride from anywhere)

The phones need a server they can reach from anywhere, not your laptop.

1. **Database on [Neon](https://neon.tech)** (free): create a project and copy its connection
   string (`postgres://…?sslmode=require`). Then, in `server/`:
   `DATABASE_URL='<neon url>' npm run db:migrate`. This turns on PostGIS and creates the tables.
2. **Server on [Railway](https://railway.app)** (about $5/month, always on) or
   [Render](https://render.com) (the free plan sleeps after 15 min idle, which drops live riders):
   - New service from the GitHub repo, **root directory `server`**
   - Build: `npm install` · Start: `npm start` · Health check: `/health`
   - Variables: `DATABASE_URL` (the Neon URL), `MAPBOX_TOKEN`, `ROUTE_PROFILE=mapbox/driving`.
     `PORT` is set by the host.
   - Open `https://<your-service>/health`. It should say `{"ok":true,"mapbox":true}`.
3. **Point the app at it:** create `app/.env` with
   `EXPO_PUBLIC_API_URL=https://<your-service>`, then run `./dev.sh --clear --tunnel`.
   Friends open Expo Go and scan the QR code. They need the Metro tunnel too, so keep your
   laptop running (or use EAS Update, below).

## Share the app with friends (EAS Update, no laptop needed)

The app's code is published to Expo's servers, so anyone can open it in **Expo Go**, on Wi-Fi
or mobile data, without your laptop or a tunnel. Data comes from the online server.

- **Open it:** scan [`ridesync-qr.png`](ridesync-qr.png) with the phone camera (iPhone) or
  Expo Go (Android), or in Expo Go tap *Enter URL manually* and type
  `exps://u.expo.dev/9f728053-79c1-42a2-899b-fae239a45a1b?channel-name=main&runtime-version=exposdk:58.0.0`
- **Publish a new version** (in `app/`): `npm run publish -- "what changed"`.
  Everyone gets it the next time they open the app (close it fully and reopen).
- The published app uses `EXPO_PUBLIC_API_URL` from the EAS `production` environment
  (`npx eas-cli env:list --environment production`), not `app/.env`.
- It must stay Expo Go compatible: `runtimeVersion` is `exposdk:58.0.0`. After an Expo SDK
  upgrade, change it to the new SDK version.

## Week 1 notes

What was hard this week:

- Expo Go's sign-in: the computer (`npx expo login`) and the phone must use the same Expo account.
- After installing packages or changing the entry file, restart Metro with `npx expo start --clear`.
- `<Link asChild>` around a `Pressable` that uses a style function drops the button's styles.
- 
