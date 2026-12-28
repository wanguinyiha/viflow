// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliveries, residentProfiles, watchlistEntries } from "@/lib/db/schema";
import { seedDemo } from "@/lib/seed";
import { resetDb } from "../helpers/db";

beforeEach(resetDb);

it("the demo data can be reset while there are deliveries and a watchlist", async () => {
  await seedDemo(db);
  const [home] = await db.select().from(residentProfiles);
  const hostel = await db.query.hostels.findFirst({ where: (h, { eq }) => eq(h.slug, "viflow-demo") });
  await db.insert(deliveries).values({
    hostelId: hostel!.id, residentId: home.userId, roomId: home.roomId,
    courierName: "Rider", leaveBy: new Date(),
  });
  await db.insert(watchlistEntries).values({ hostelId: hostel!.id, fullName: "Someone", reason: "Test" });

  await seedDemo(db);
  expect(await db.select().from(deliveries)).toEqual([]);
  expect(await db.select().from(watchlistEntries)).toEqual([]);
  expect(await db.select().from(residentProfiles)).toHaveLength(1);
});
