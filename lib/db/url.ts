/** The database address. Netlify gives its own database's address in NETLIFY_DB_URL. */
export function databaseUrl(env: Record<string, string | undefined> = process.env) {
  return env.DATABASE_URL || env.NETLIFY_DB_URL;
}
