import { createClientIpResolver } from './client-ip.js';
export function validateProductionEnvironment(env = process.env) {
  if (env.NODE_ENV !== 'production') return;
  createClientIpResolver(env);
  if (!env.DATABASE_URL)
    throw Error('Production requires DATABASE_URL; demo mode is not permitted.');
  let database;
  try {
    database = new URL(env.DATABASE_URL);
  } catch {
    throw Error('Production DATABASE_URL is invalid.');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol))
    throw Error('Production requires a PostgreSQL database URL.');
  if (env.MANAGED_LOCAL_POSTGRES === 'true')
    throw Error('Production must use a separately managed PostgreSQL service.');
  if (env.COOKIE_SECURE !== 'true')
    throw Error('Production requires COOKIE_SECURE=true and an HTTPS reverse proxy.');
  let origin;
  try {
    origin = new URL(env.PUBLIC_ORIGIN);
  } catch {
    throw Error('Production requires PUBLIC_ORIGIN=https://your-company-domain.');
  }
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  )
    throw Error('PUBLIC_ORIGIN must be an HTTPS origin without credentials, path or query.');
}
