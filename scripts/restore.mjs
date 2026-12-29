// Puts a backup into an EMPTY database, and its photos into ./uploads.
//
//   DATABASE_URL=postgres://… node scripts/restore.mjs backups/viflow-2030-01-31T02-00-00
//
// It refuses a database that already has tables, so it can never replace one.
import { cp, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import pg from "pg";
import { checksums, databaseUrl, runPg, sha256 } from "./pg-tools.mjs";

const source = resolve(process.argv[2] ?? "");
if (!process.argv[2] || !existsSync(join(source, "manifest.json"))) {
  console.error("Give the folder of a backup: node scripts/restore.mjs <folder>");
  process.exit(1);
}

const manifest = JSON.parse(await readFile(join(source, "manifest.json"), "utf8"));
const dump = join(source, "database.dump");
const saved = await checksums(join(source, "uploads"));
const damaged = Object.keys(manifest.uploads).filter((name) => saved[name] !== manifest.uploads[name]);
if ((await sha256(dump)) !== manifest.database || damaged.length > 0) {
  console.error(`This backup is damaged${damaged.length ? ` (${damaged.length} photos)` : ""}. Nothing was changed.`);
  process.exit(1);
}

async function query(text) {
  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    return (await client.query(text)).rows;
  } finally {
    await client.end();
  }
}

const [{ tables }] = await query(
  "select count(*)::int as tables from pg_tables where schemaname not in ('pg_catalog', 'information_schema')"
);
if (tables > 0) {
  console.error(`This database already has ${tables} tables. Restore into a new, empty one. Nothing was changed.`);
  process.exit(1);
}

runPg("pg_restore", [
  "--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction",
  `--dbname=${new URL(databaseUrl()).pathname.slice(1)}`, dump,
]);
if (existsSync(join(source, "uploads"))) {
  await cp(join(source, "uploads"), "uploads", { recursive: true, force: false });
}
const [counts] = await query(
  "select (select count(*) from profiles)::int as people, (select count(*) from visits)::int as visits"
);
console.log(`✓ restored: ${counts.people} people, ${counts.visits} visits, ${Object.keys(saved).length} photos`);
