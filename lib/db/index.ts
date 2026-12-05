import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

// Dev-server HMR keeps module instances alive across reloads — reuse the pool
// so we never leak connections.
const globalForDb = globalThis as unknown as { __pgPool?: pg.Pool };

function createPool(): pg.Pool {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set — copy .env.example to .env and run npm run db:migrate"
    );
  }
  return new pg.Pool({ connectionString: url, max: 10 });
}

export const pool = globalForDb.__pgPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.__pgPool = pool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
export { schema };
