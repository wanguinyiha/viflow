// Shared by backup.mjs and restore.mjs: finds the Postgres programs and runs them.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

function find(name) {
  if (process.env.PG_BIN) return join(process.env.PG_BIN, name);
  if (process.platform === "win32") {
    for (const version of ["18", "17", "16"]) {
      const path = `C:\\Program Files\\PostgreSQL\\${version}\\bin\\${name}.exe`;
      if (existsSync(path)) return path;
    }
  }
  return name;
}

export function databaseUrl() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
  return process.env.DATABASE_URL;
}

/** Runs pg_dump or pg_restore; the password stays out of the list of programs. */
export function runPg(name, args) {
  const url = new URL(databaseUrl());
  const result = spawnSync(find(name), args, {
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
    env: {
      ...process.env,
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: url.pathname.slice(1),
      ...(url.searchParams.get("sslmode") && { PGSSLMODE: url.searchParams.get("sslmode") }),
    },
  });
  if (result.error) throw new Error(`${name} could not be started: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${name} failed.`);
}

export function sha256(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(path).on("data", (part) => hash.update(part)).on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

/** Every file in a folder with its checksum, by its path in that folder. */
export async function checksums(folder) {
  const found = {};
  if (!existsSync(folder)) return found;
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    found[path.slice(folder.length + 1).replaceAll("\\", "/")] = await sha256(path);
  }
  return found;
}
