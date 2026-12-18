// Settings read from server/.env (loaded by `tsx --env-file=.env`).
export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://ridesync:ridesync@localhost:5433/ridesync',
  mapboxToken: process.env.MAPBOX_TOKEN?.trim() || null,
  routeProfile: process.env.ROUTE_PROFILE?.trim() || 'mapbox/driving',
};
