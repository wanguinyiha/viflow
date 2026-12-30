// Takes the pictures in docs/screenshots of the running app, with demo data.
//
//   BASE_URL=http://localhost:3000 node scripts/screenshots.mjs
//
// It replaces everything in that server's database with demo data (the server
// needs ALLOW_SEED=true in production mode), so never use it on real data.
import { chromium, devices } from "@playwright/test";
import { copyFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";

const base = process.env.BASE_URL;
if (!base) {
  console.error("Set BASE_URL to a server whose database may be replaced with demo data.");
  process.exit(1);
}
const out = "docs/screenshots";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, reducedMotion: "reduce" };
const phone = { ...devices["iPhone 13"], defaultBrowserType: undefined, reducedMotion: "reduce" };

async function visit(options, role) {
  const context = await browser.newContext({ ...options, baseURL: base });
  const page = await context.newPage();
  if (role) {
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel("Email").fill(`${role}@viflow.com`);
    await page.getByLabel("Password").fill(`${role}123`);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL("**/dashboard/**");
  }
  return page;
}

async function shoot(page, name, { path, show } = {}) {
  if (path) await page.goto(path, { waitUntil: "networkidle" });
  // Places what the picture is about just below the bar at the top.
  if (show) await page.getByText(show).first().evaluate((el) => {
    el.scrollIntoView();
    window.scrollBy(0, -100);
  });
  await page.waitForTimeout(400);
  const png = await page.screenshot();
  await sharp(png).png({ palette: true, quality: 90 }).toFile(`${out}/${name}.png`);
  console.log(name);
}

const post = async (page, url, data) => {
  const res = await page.request.post(url, { data });
  if (!res.ok()) throw new Error(`${url}: ${res.status()} ${await res.text()}`);
  return res.json();
};

// Nobody real is in these pictures: the visitor and the ID card are drawn.
const face = (x, y, size) => `<g transform="translate(${x} ${y}) scale(${size})">
  <path d="M-52 78c4-38 28-50 52-50s48 12 52 50z" fill="#1d4ed8"/><rect x="-13" y="8" width="26" height="30" rx="12" fill="#8d5a3b"/>
  <ellipse cy="-14" rx="31" ry="37" fill="#9c6644"/><path d="M-33-16c-3-40 16-48 33-48s36 8 33 48c-6-18-14-24-33-24s-27 6-33 24z" fill="#1f1410"/>
  <circle cx="-11" cy="-14" r="3.2"/><circle cx="11" cy="-14" r="3.2"/><path d="M-10 4q10 8 20 0" fill="none" stroke="#4a2513" stroke-width="3" stroke-linecap="round"/></g>`;
const picture = (body) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">${body}</svg>`)).jpeg().toBuffer();
const selfie = await picture(`<rect width="1200" height="900" fill="#cbd5e1"/><rect x="760" width="300" height="560" fill="#e2e8f0"/>${face(600, 480, 5)}`);
const card = await picture(`<rect width="1200" height="900" fill="#64748b"/><rect x="110" y="150" width="980" height="600" rx="36" fill="#f1f5f9"/>
  <rect x="110" y="150" width="980" height="96" fill="#0f766e"/><g font-family="Arial, sans-serif"><text x="150" y="216" font-size="44" fill="#fff" font-weight="700">SAMPLE IDENTITY CARD</text>
  <rect x="160" y="290" width="300" height="380" fill="#cbd5e1"/>${face(310, 500, 2.4)}
  <g font-size="28" fill="#475569"><text x="510" y="330">NAME</text><text x="510" y="450">ID NUMBER</text><text x="510" y="570">DATE OF BIRTH</text></g>
  <g font-size="52" fill="#0f172a" font-weight="700"><text x="510" y="385">WANJA NDUTA</text><text x="510" y="505">31482907</text><text x="510" y="625">14.03.2001</text></g></g>`);

// --- demo data: the seed, and one visitor who used the real registration form
const admin = await visit(desktop, "admin");
await post(admin, "/api/seed");
const admin2 = await visit(desktop, "admin");
const resident = await visit(phone, "resident");
const { room_id: roomId } = await (await resident.request.get("/api/resident/data?type=room")).json();
const invite = async (visitorName, visitStart) =>
  (await post(resident, "/api/resident/crud", {
    action: "create_invitation", visitorName, visitorEmail: `${visitorName.split(" ")[0].toLowerCase()}@example.com`,
    roomId, visitStart, reason: "Study group",
  })).invitation;
const guest = await invite("Wanja Nduta", new Date().toISOString());

const visitor = await visit(phone);
await visitor.goto(`/register?invitation=${guest.id}`, { waitUntil: "networkidle" });
await visitor.getByLabel("Phone").fill("+254 700 000111");
await visitor.getByLabel("ID Number").fill("31482907");
await visitor.getByLabel("Registration Number").fill("N/A");
await visitor.getByLabel("Photo of your face").setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: selfie });
await visitor.getByLabel("Photo of your ID").setInputFiles({ name: "id.jpg", mimeType: "image/jpeg", buffer: card });
await visitor.getByText("The photo looks good.").nth(1).waitFor();
await visitor.getByRole("list", { name: "How to take a good photo" }).scrollIntoViewIfNeeded();
await shoot(visitor, "visitor-photos-phone");
await visitor.getByRole("checkbox").check();
await visitor.getByRole("button", { name: "Complete Registration" }).click();
await visitor.waitForURL("**/pass/**", { timeout: 90_000 });
await visitor.getByRole("article").waitFor();
await shoot(visitor, "visitor-pass-phone");
await shoot(await visit(desktop, "visitor"), "visitor-dashboard", { path: "/dashboard/visitor" });

// --- resident
await shoot(resident, "resident-dashboard-phone", { path: "/dashboard/resident", show: "Your visitors now" });
await shoot(resident, "resident-share-phone", { path: `/dashboard/resident/invitations/${guest.id}`, show: "Visit code" });
const residentDesk = await visit(desktop, "resident");
await shoot(residentDesk, "resident-invite", { path: "/dashboard/resident/invitations/new" });
await shoot(residentDesk, "resident-dashboard", { path: "/dashboard/resident" });

// --- guard
const lookUp = async (page, code) => {
  await page.getByPlaceholder("VF-A2B3C").fill(code);
  await page.getByRole("button", { name: "Verify", exact: true }).click();
};
for (const [name, options] of [["guard-verify", desktop], ["guard-verify-phone", phone]]) {
  const guard = await visit(options, "guard");
  await guard.goto("/dashboard/guard/verify", { waitUntil: "networkidle" });
  await lookUp(guard, guest.visit_code);
  await guard.getByRole("img", { name: /^ID of/ }).waitFor();
  await guard.getByRole("region", { name: "Photo check" }).scrollIntoViewIfNeeded();
  await shoot(guard, name);
  if (name === "guard-verify-phone") {
    await guard.context().setOffline(true);
    await lookUp(guard, guest.visit_code);
    await guard.getByText("From the signed offline list").scrollIntoViewIfNeeded();
    await shoot(guard, "guard-offline-phone");
  }
}

// --- admin
await shoot(admin2, "admin-dashboard", { path: "/dashboard/admin" });
await shoot(admin2, "admin-audit", { path: "/dashboard/admin/audit" });
await shoot(admin2, "admin-rooms", { path: "/dashboard/admin/rooms" });
await shoot(await visit(phone, "admin"), "admin-dashboard-phone", { path: "/dashboard/admin" });
await shoot(await visit(desktop), "landing", { path: "/" });

await browser.close();

// The home page shows these.
mkdirSync("public/screenshots", { recursive: true });
for (const name of [
  "guard-verify", "guard-verify-phone", "guard-offline-phone", "resident-invite", "resident-share-phone",
  "visitor-photos-phone", "visitor-pass-phone", "admin-dashboard", "admin-audit",
]) {
  copyFileSync(`${out}/${name}.png`, `public/screenshots/${name}.png`);
}
