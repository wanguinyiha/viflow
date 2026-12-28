// Local dev Postgres cluster control (the ./.pgdata cluster used by .env).
//
//   node scripts/db-ctl.mjs start | stop | status | restart
//
// The cluster lives in ./.pgdata and listens on the port declared in
// ./.pgdata/postgresql.conf (5434 by default). Log: ./.pgdata/server.log
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

const root = process.cwd();
const dataDir = join(root, ".pgdata");
const logFile = join(dataDir, "server.log");

function findPgCtl() {
  const bin = process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl";
  const candidates = [];
  if (process.platform === "win32") {
    for (const base of ["C:\\Program Files", "C:\\Program Files (x86)"]) {
      for (const v of ["18", "17", "16", "15", "14", "13"]) {
        candidates.push(join(base, "PostgreSQL", v, "bin", bin));
      }
    }
  } else {
    candidates.push(`/usr/lib/postgresql/bin/${bin}`, `/usr/local/bin/${bin}`, `/opt/homebrew/bin/${bin}`);
  }
  for (const c of candidates) if (existsSync(c)) return c;
  // Fall back to PATH
  const pathDirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const d of pathDirs) {
    const c = join(d, bin);
    if (existsSync(c)) return c;
  }
  return null;
}

function readPort() {
  try {
    const conf = readFileSync(join(dataDir, "postgresql.conf"), "utf8");
    const m = conf.match(/^\s*port\s*=\s*(\d+)/m);
    if (m) return m[1];
  } catch {
    /* no cluster yet */
  }
  return "5434";
}

function run(pgCtl, args) {
  return spawnSync(pgCtl, args, { stdio: "inherit", windowsHide: true });
}

const cmd = process.argv[2] ?? "status";

if (!existsSync(dataDir)) {
  console.error(
    `No local cluster at ${dataDir}.\n` +
      `Create one with:  "${process.platform === "win32" ? "initdb" : "initdb"} -D .pgdata -U postgres --auth=trust" ` +
      `then set port = 5434 in .pgdata/postgresql.conf`
  );
  process.exit(1);
}

const pgCtl = findPgCtl();
if (!pgCtl) {
  console.error("pg_ctl not found — install PostgreSQL or add its bin/ directory to PATH.");
  process.exit(1);
}

const port = readPort();

switch (cmd) {
  case "start": {
    const status = spawnSync(pgCtl, ["-D", dataDir, "status"], { stdio: "ignore", windowsHide: true });
    if (status.status === 0) {
      console.log(`Postgres already running on port ${port}.`);
      break;
    }
    console.log(`Starting Postgres (.pgdata, port ${port})…`);
    const res = run(pgCtl, ["-D", dataDir, "-l", logFile, "-w", "start"]);
    if (res.status !== 0) {
      console.error(`Start failed — see ${logFile}`);
      process.exit(res.status ?? 1);
    }
    console.log(`Ready. DATABASE_URL should point at 127.0.0.1:${port}`);
    break;
  }
  case "stop": {
    const res = run(pgCtl, ["-D", dataDir, "-m", "fast", "-w", "stop"]);
    if (res.status !== 0) console.error("Stop failed (was it running?)");
    break;
  }
  case "restart": {
    run(pgCtl, ["-D", dataDir, "-m", "fast", "-w", "stop"]);
    const res = run(pgCtl, ["-D", dataDir, "-l", logFile, "-w", "start"]);
    process.exit(res.status ?? 1);
    break;
  }
  case "status": {
    const res = run(pgCtl, ["-D", dataDir, "status"]);
    if (res.status !== 0) console.log(`Postgres is NOT running (port ${port}). Start it: npm run db:start`);
    break;
  }
  default:
    console.error(`Unknown command "${cmd}". Use: start | stop | restart | status`);
    process.exit(1);
}
