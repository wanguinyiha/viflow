// Applies SQL migrations from ./drizzle to DATABASE_URL.
// Run: npm run db:migrate   (Node 22 strips TS types natively)
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { databaseUrl } from "../lib/db/url.ts";

const url = databaseUrl();
if (!url) {
  console.error("DATABASE_URL is not set — copy .env.example to .env first");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("✓ migrations applied");
} finally {
  await client.end();
}
