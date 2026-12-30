// Records short takes of the real app. The pointer is not filmed: its path and clicks are saved and drawn later.
// Needs scripts/serve.mjs running with fresh demo data. Usage: node v2/record.mjs [take names, comma separated]
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(root, "../package.json"))("@playwright/test");
const user = JSON.parse(readFileSync(path.join(root, "recordings/demo-account.json"), "utf8"));
const wanted = process.argv[2]?.split(",") ?? ["open", "focus", "ask", "habits", "more", "look", "words"];
// Made-up place as well: the app shows its time zone.
process.env.TZ = "Europe/London";
if (Intl.DateTimeFormat().resolvedOptions().timeZone !== "Europe/London") throw new Error("The time zone was not set");
const SITE = "http://localhost:3100";
const SIZE = { width: 1440, height: 810 };
const SCALE = 2;
const browser = await chromium.launch({ channel: "chrome", args: [`--force-device-scale-factor=${SCALE}`] });
const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: SCALE, locale: "en-US", timezoneId: "Europe/London", colorScheme: "dark" });
const speak = (value) => context.addCookies([{ name: "myday_locale", value, url: SITE }]);
await speak("en");
const page = await context.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const afternoon = new Date();
afternoon.setHours(13, 40, 0, 0);
await page.clock.install({ time: afternoon });
let shift = afternoon - Date.now();
const tellServer = () => writeFileSync(path.join(root, "recordings/clock.txt"), String(shift));
tellServer();
const cdp = await context.newCDPSession(page);
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

let zero = 0;
let events = [];
let marks = {};
let from = { x: 900, y: 560 };
const now = () => Date.now() / 1000 - zero;
const mark = (name) => { marks[name] = +now().toFixed(3); };
async function rect(target, name) {
  const b = await target.boundingBox();
  marks[`${name}Box`] = [b.x, b.y, b.width, b.height].map(Math.round);
}
async function moveTo(target, ms = 800, offset = 0) {
  const b = await target.boundingBox();
  const to = { x: b.x + b.width / 2 + offset, y: b.y + b.height / 2 };
  events.push({ type: "move", t: +now().toFixed(3), length: ms / 1000, x: Math.round(to.x), y: Math.round(to.y) });
  const begin = Date.now();
  for (let k = 0; k < 1; ) {
    k = Math.min(1, (Date.now() - begin) / ms);
    const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
    await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
    await sleep(25);
  }
  from = to;
}
async function click(hold = 60) {
  events.push({ type: "down", t: +now().toFixed(3) });
  await page.mouse.down();
  await sleep(hold);
  await page.mouse.up();
  events.push({ type: "up", t: +now().toFixed(3) });
}
async function take(id, act) {
  const folder = path.join(root, "recordings/v2", id);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const frames = [];
  events = [];
  marks = {};
  const begin = { ...from };
  const onFrame = ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const file = `${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(path.join(folder, file), Buffer.from(data, "base64"));
    frames.push([metadata.timestamp, file]);
  };
  cdp.on("Page.screencastFrame", onFrame);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: SIZE.width * SCALE, maxHeight: SIZE.height * SCALE });
  await sleep(500);
  zero = Date.now() / 1000;
  await act();
  const length = now();
  await cdp.send("Page.stopScreencast");
  cdp.off("Page.screencastFrame", onFrame);
  writeFileSync(path.join(folder, "take.json"), JSON.stringify({ length, begin, events, marks, frames: frames.map(([t, f]) => [+(t - zero).toFixed(3), f]) }));
  console.log(id, `${length.toFixed(1)} s, ${(frames.length / (length + 0.5)).toFixed(0)} pictures a second`, JSON.stringify(marks));
}
const home = async () => {
  await page.goto(`${SITE}/`);
  await page.getByText("Alex").first().waitFor();
  await sleep(1800);
};

await page.goto(`${SITE}/login`);
await page.locator('input[type="email"]').fill(user.email);
await page.locator('input[type="password"]').first().fill(user.password);
await page.getByRole("button", { name: /^sign in$/i }).click();
await page.waitForURL(`${SITE}/`);
await page.getByText("Today's schedule").first().waitFor();
await sleep(1500);

if (wanted.includes("open")) {
  const landing = page.getByRole("checkbox", { name: /landing page/i }).or(page.getByRole("button", { name: /complete: finish the landing page/i })).first();
  await take("open", async () => {
    await rect(landing, "tick");
    await sleep(3000);
    await moveTo(landing, 1000);
    await sleep(500);
    mark("click");
    await click();
    await sleep(20000);
  });
}
if (wanted.includes("focus")) {
  await page.goto(`${SITE}/focus`);
  const start = page.getByRole("button", { name: /^start/i }).first();
  await start.waitFor();
  const task = page.getByLabel("Task", { exact: true }).first();
  if (await task.evaluate((el) => el.tagName === "SELECT")) await task.selectOption({ label: "Send the invoice" });
  else { await task.click(); await page.getByRole("option", { name: "Send the invoice" }).click(); }
  await sleep(1200);
  await take("focus", async () => {
    await sleep(600);
    await rect(start, "start");
    await moveTo(start, 900);
    await sleep(200);
    mark("start");
    await click();
    const finish = page.getByRole("button", { name: /hold to finish/i });
    await finish.waitFor();
    await sleep(2200);
    mark("jump");
    await page.clock.fastForward("25:00");
    shift += 25 * 60_000;
    tellServer();
    await sleep(500);
    await rect(finish, "finish");
    await moveTo(finish, 700);
    mark("hold");
    await click(1900);
    mark("saved");
    await sleep(3500);
  });
}
if (wanted.includes("ask")) {
  await page.goto(`${SITE}/ai`);
  const box = page.getByRole("textbox").last();
  await box.waitFor();
  await sleep(1200);
  await take("ask", async () => {
    await sleep(400);
    await rect(box, "box");
    await moveTo(box, 800);
    await click();
    await sleep(500);
    mark("type");
    const text = "Add a meeting tomorrow at 10: project review";
    const begin = Date.now();
    for (const [i, letter] of [...text].entries()) {
      await sleep(begin + (i * 2900) / text.length - Date.now());
      await page.keyboard.type(letter);
    }
    await sleep(500);
    mark("send");
    await page.keyboard.press("Enter");
    const card = page.getByRole("region", { name: /project review/i });
    await card.waitFor();
    mark("card");
    await sleep(2600);
    await rect(card, "card");
    const add = card.getByRole("button", { name: /add/i }).first();
    await moveTo(add, 900);
    await sleep(250);
    mark("yes");
    await click();
    await sleep(1500);
    const link = page.getByRole("link", { name: "Calendar" }).first();
    await moveTo(link, 700);
    mark("calendar");
    await click();
    const event = page.getByText(/project review/i).filter({ visible: true }).first();
    await event.waitFor();
    mark("there");
    await sleep(700);
    await rect(event, "event");
    await sleep(3500);
  });
}
if (wanted.includes("habits")) {
  await page.goto(`${SITE}/habits`);
  await page.getByText("Drink water").first().waitFor();
  await sleep(1200);
  await page.screenshot({ path: path.join(root, "recordings/v2/habits-page.png") });
  const day = afternoon.toLocaleDateString("en-US", { month: "long", day: "numeric" });
  const today = (name) => page.getByRole("button", { name: new RegExp(`mark done: ${name}, ${day}`, "i") }).first();
  const ticks = today("drink water");
  const second = today("read 20 pages");
  await take("habits", async () => {
    await sleep(500);
    await rect(ticks, "one");
    await moveTo(ticks, 900);
    await sleep(200);
    mark("one");
    await click();
    await sleep(900);
    await moveTo(second, 600);
    mark("two");
    await click();
    await sleep(4000);
  });
}
if (wanted.includes("more")) {
  await home();
  const link = (name) => page.getByRole("navigation").getByRole("link", { name, exact: true }).first();
  await moveTo(link("Projects"), 300);
  await take("more", async () => {
    await sleep(400);
    for (const name of ["Projects", "Notes", "Analytics", "Reminders"]) {
      await moveTo(link(name), 450);
      mark(name);
      await click();
      await sleep(1900);
    }
    await sleep(1500);
  });
}
if (wanted.includes("look")) {
  await home();
  const theme = page.getByRole("button", { name: /theme|light|cream/i }).first();
  await take("look", async () => {
    await sleep(500);
    await rect(theme, "theme");
    await moveTo(theme, 900);
    await sleep(200);
    mark("click");
    await click();
    await sleep(3000);
  });
}
if (wanted.includes("words")) {
  for (const locale of ["en", "ru", "uz"]) {
    await speak(locale);
    await home();
    await page.screenshot({ path: path.join(root, `recordings/v2/words-${locale}.png`) });
  }
  await speak("en");
}
console.log("page errors:", errors.length, errors.join("; "));
await browser.close();
