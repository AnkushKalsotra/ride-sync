// Settings read from server/.env (loaded by `tsx --env-file=.env`).
export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://ridesync:ridesync@localhost:5433/ridesync',
  mapboxToken: process.env.MAPBOX_TOKEN?.trim() || null,
  // Google sign-in: a "Web application" OAuth client. Off until both are set.
  google:
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
      ? { clientId: process.env.GOOGLE_CLIENT_ID.trim(), clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim() }
      : null,
  // This server's address as browsers see it. Render sets RENDER_EXTERNAL_URL itself.
  publicUrl: (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, ''),
  // The published app in Expo Go (same values as app/app.json).
  easProjectId: '9f728053-79c1-42a2-899b-fae239a45a1b',
  expoRuntime: 'exposdk:58.0.0',
  routeProfile: process.env.ROUTE_PROFILE?.trim() || 'mapbox/driving',
};
