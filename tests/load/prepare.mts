// Fills a separate database for the load test (see README.md here). Everything
// in it is replaced, so it only accepts a database whose name ends in "_load".
import bcrypt from "bcryptjs";
import pg from "pg";

const url = process.env.DATABASE_URL ?? "";
const client = new pg.Client({ connectionString: url });
if (!client.database?.endsWith("_load")) {
  console.error('DATABASE_URL must name a database that ends in "_load"; this deletes everything in it.');
  process.exit(1);
}

const RESIDENTS = 500;
const PAST_VISITS = 50_000;
const EXPECTED_TODAY = 6_000;
const INSIDE = 100;
const GUARDS = 10;

await client.connect();
try {
  await client.query("begin");
  const { rows: tables } = await client.query<{ name: string }>(
    `select quote_ident(tablename) as name from pg_tables where schemaname = 'public'`
  );
  if (!tables.length) throw new Error("No tables yet: run npm run db:migrate on this database first");
  await client.query(`truncate ${tables.map((t) => t.name).join(", ")} cascade`);

  const { rows: [hostel] } = await client.query<{ id: string }>(
    `insert into hostels (name, slug) values ('Load Test Hostel', 'load-test') returning id`
  );
  await client.query(
    `insert into profiles (full_name, email, password_hash, role, hostel_id, email_verified_at)
     select 'Load Guard ' || n, 'guard' || n || '@load.test', $2, 'guard', $1::uuid, now()
     from generate_series(1, $3::int) n`,
    [hostel.id, await bcrypt.hash("load-test", 10), GUARDS]
  );
  await client.query(
    `insert into profiles (full_name, email, role, hostel_id, email_verified_at)
     select 'Load Resident ' || n, 'resident' || n || '@load.test', 'resident', $1::uuid, now()
     from generate_series(0, $2::int - 1) n`,
    [hostel.id, RESIDENTS]
  );
  await client.query(
    `insert into rooms (hostel_id, block, room_number, floor, is_occupied)
     select $1::uuid, 'L', 'L-' || n, 1, true from generate_series(0, $2::int / 4 - 1) n`,
    [hostel.id, RESIDENTS]
  );
  await client.query(
    `insert into resident_profiles (user_id, room_id)
     select p.id, r.id from generate_series(0, $1::int - 1) n
     join profiles p on p.email = 'resident' || n || '@load.test'
     join rooms r on r.room_number = 'L-' || n / 4`,
    [RESIDENTS]
  );
  // One visitor per person expected today; earlier visits reuse them.
  await client.query(
    `insert into profiles (full_name, email, role, email_verified_at)
     select 'Load Visitor ' || n, 'visitor' || n || '@load.test', 'visitor', now()
     from generate_series(0, $1::int - 1) n`,
    [EXPECTED_TODAY]
  );
  await client.query(
    `insert into visitor_profiles (user_id, full_name, email, phone, id_number, id_verified)
     select id, full_name, email, '+2547' || lpad(n::text, 8, '0'), (30000000 + n)::text, true
     from (select *, substring(email from '\\d+')::int as n from profiles where role = 'visitor') v`
  );
  await client.query(
    `insert into watchlist_entries (hostel_id, full_name, id_number, phone, reason)
     select $1::uuid, 'Listed Person ' || n, (90000000 + n)::text, '+2541' || lpad(n::text, 8, '0'), 'Load test'
     from generate_series(1, 50) n`,
    [hostel.id]
  );

  // Codes: H = earlier visit, I = inside now, T = expected today.
  const addVisits = async (prefix: string, count: number, status: string, start: string) => {
    await client.query(
      `insert into invitations
         (visit_code, resident_id, visitor_id, visitor_email, visitor_name, room_id, hostel_id,
          visit_start, visit_end, status, created_at)
       select $1 || '-' || n, rp.user_id, v.id, v.email, v.full_name, rp.room_id, $2::uuid,
              s.at, s.at + interval '8 hours', 'accepted', s.at
       from generate_series(0, $3::int - 1) n
       cross join lateral (select ${start} as at) s
       join profiles p on p.email = 'resident' || n % $4::int || '@load.test'
       join resident_profiles rp on rp.user_id = p.id
       join visitor_profiles v on v.email = 'visitor' || n % $5::int || '@load.test'`,
      [prefix, hostel.id, count, RESIDENTS, EXPECTED_TODAY]
    );
    await client.query(
      `insert into visits
         (invitation_id, visit_code, visitor_id, resident_id, room_id, hostel_id, status,
          checked_in_at, checked_out_at, created_at)
       select id, visit_code, visitor_id, resident_id, room_id, hostel_id, $2::visit_status,
              case when $2 <> 'authorized' then visit_start end,
              case when $2 = 'checked_out' then visit_start + interval '3 hours' end, visit_start
       from invitations where visit_code like $1 || '-%'`,
      [prefix, status]
    );
  };
  await addVisits("H", PAST_VISITS, "checked_out", "now() - interval '1 day' - n * interval '10 minutes'");
  await addVisits("I", INSIDE, "checked_in", "now() - interval '1 hour'");
  await addVisits("T", EXPECTED_TODAY, "authorized", "now()");

  await client.query(
    `insert into visit_logs (visit_id, action, performed_by, created_at)
     select v.id, a.action, g.id, a.at from visits v
     cross join lateral (values ('checked_in', v.checked_in_at), ('checked_out', v.checked_out_at)) a(action, at)
     cross join (select id from profiles where email = 'guard1@load.test') g
     where a.at is not null`
  );
  await client.query(
    `insert into audit_logs (user_id, action, entity_type, entity_id, hostel_id, created_at)
     select performed_by, 'visit_' || action, 'visit', visit_id, $1::uuid, created_at from visit_logs`,
    [hostel.id]
  );
  await client.query("commit");
  await client.query("analyze");
  console.log(`Ready: ${PAST_VISITS} earlier visits, ${INSIDE} people inside, ${EXPECTED_TODAY} expected today`);
} finally {
  await client.end();
}
