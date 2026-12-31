// Seeds demo data only when the database has no profiles yet.
// Fresh checkouts and CI run this before the dev/prod server starts;
// existing databases are left untouched.
// Run: npm run seed:demo   (Node 22 strips TS types natively)
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../lib/db/schema.ts";
import { databaseUrl } from "../lib/db/url.ts";
import { seedDemoIfEmpty } from "../lib/seed.ts";

const url = databaseUrl();
if (!url) {
  console.error("DATABASE_URL is not set — copy .env.example to .env first");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const db = drizzle(client, { schema });
  const log = await seedDemoIfEmpty(db);
  if (log) {
    console.log("Seeded demo data:");
    for (const line of log) console.log(`  - ${line}`);
  } else {
    console.log("Profiles already present — skipping seed");
  }
} finally {
  await client.end();
}
