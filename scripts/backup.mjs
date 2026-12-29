// Copies the database and the visitors' photos into one new folder.
//
//   node --env-file-if-exists=.env scripts/backup.mjs [folder]     (default: ./backups)
//
// The copy holds ID photos: keep it encrypted, and delete it when it is old.
import { cp, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { checksums, runPg, sha256 } from "./pg-tools.mjs";

const stamp = new Date().toISOString().replace(/\.\d+Z$/, "").replaceAll(":", "-");
const target = join(resolve(process.argv[2] ?? "backups"), `viflow-${stamp}`);
await mkdir(target, { recursive: true });

// The database first: a photo that arrives in between is then only an extra
// file, and not a visitor whose photo is missing.
const dump = join(target, "database.dump");
runPg("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--file=${dump}`]);
if (existsSync("uploads")) await cp("uploads", join(target, "uploads"), { recursive: true });

const uploads = await checksums(join(target, "uploads"));
await writeFile(
  join(target, "manifest.json"),
  JSON.stringify({ madeAt: new Date().toISOString(), database: await sha256(dump), uploads }, null, 2)
);
console.log(`✓ ${target}: database and ${Object.keys(uploads).length} photos`);
