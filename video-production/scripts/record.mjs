// Records the real app, scene by scene, in time with the voice. Needs scripts/serve.mjs running.
// Usage: node scripts/record.mjs [scene ids, comma separated]
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(root, "../package.json"))("@playwright/test");
const script = JSON.parse(readFileSync(path.join(root, "scripts/narration.json"), "utf8"));
const times = JSON.parse(readFileSync(path.join(root, "audio", script.voice, "times.json"), "utf8"));
const user = JSON.parse(readFileSync(path.join(root, "recordings/demo-account.json"), "utf8"));
const wanted = process.argv[2]?.split(",") ?? ["day", "focus", "sentence", "look"];
const SITE = "http://localhost:3100";
const SIZE = { width: 1600, height: 900 };
const SCALE = 1.5;

const browser = await chromium.launch({ channel: "chrome", args: [`--force-device-scale-factor=${SCALE}`] });
const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: SCALE, locale: "en-US", colorScheme: "dark" });
await context.addCookies([{ name: "myday_locale", value: "en", url: SITE }]);
// A recording has no pointer of its own: draw one that follows the mouse.
await context.addInitScript(() => {
  const add = () => {
    const el = document.createElement("div");
    el.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2v21l5.6-5 3.9 9 4.3-1.9-3.9-8.8H21z" fill="#FFF6DC" stroke="#0B0A08" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    el.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(1180px,700px)";
    document.documentElement.append(el);
    addEventListener("mousemove", (e) => { el.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; }, true);
  };
  if (document.documentElement) add(); else addEventListener("DOMContentLoaded", add);
});
const page = await context.newPage();
page.setDefaultTimeout(8000);
const afternoon = new Date();
afternoon.setHours(13, 40, 0, 0);
await page.clock.install({ time: afternoon });
// The demo server follows the same clock (demo-clock.cjs).
let shift = afternoon - Date.now();
const tellServer = () => writeFileSync(path.join(root, "recordings/clock.txt"), String(shift));
tellServer();
await new Promise((r) => setTimeout(r, 300));
const cdp = await context.newCDPSession(page);
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

let from = { x: 1180, y: 700 };
await page.mouse.move(from.x, from.y);
async function moveTo(target, ms = 700) {
  const box = await target.boundingBox();
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const begin = Date.now();
  for (let k = 0; k < 1; ) {
    k = Math.min(1, (Date.now() - begin) / ms);
    const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
    await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
    await sleep(12);
  }
  from = to;
}

/** `act` gets `at(line, plus)`: it waits until that line of the voice starts. */
async function record(id, act) {
  if (!wanted.includes(id)) return;
  const lines = times.filter((t) => t.scene === id);
  const start = lines[0].start - 0.4;
  const next = times.find((t) => t.start > lines.at(-1).end)?.start ?? lines.at(-1).end + 1;
  const length = next - 0.4 - start;
  const folder = path.join(root, "recordings", id);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const frames = [];
  let zero = Date.now() / 1000;
  const onFrame = ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const file = `${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(path.join(folder, file), Buffer.from(data, "base64"));
    frames.push([metadata.timestamp, file]);
  };
  cdp.on("Page.screencastFrame", onFrame);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: SIZE.width * SCALE, maxHeight: SIZE.height * SCALE });
  await sleep(400);
  zero = Date.now() / 1000;
  const until = (s) => sleep((zero + s) * 1000 - Date.now());
  await act((line, plus = 0) => until(lines[line].start - start + plus));
  await until(length + 0.3);
  await cdp.send("Page.stopScreencast");
  cdp.off("Page.screencastFrame", onFrame);
  const list = frames.map(([t, file]) => [+(t - zero).toFixed(3), file]);
  writeFileSync(path.join(folder, "frames.json"), JSON.stringify({ start, length, frames: list }));
  console.log(id, `${length.toFixed(1)} s, ${list.length} pictures, ${(list.length / (length + 0.7)).toFixed(0)} a second`);
}

await page.goto(`${SITE}/login`);
await page.locator('input[type="email"]').fill(user.email);
await page.locator('input[type="password"]').first().fill(user.password);
await page.getByRole("button", { name: /^sign in$/i }).click();
await page.waitForURL(`${SITE}/`);
const landing = page.getByRole("checkbox", { name: /landing page/i }).or(page.getByRole("button", { name: /complete: finish the landing page/i })).first();
await page.getByText("Today's schedule").first().waitFor();
await sleep(1500);

await record("day", async (at) => {
  await at(4, -0.5);
  await moveTo(landing);
  await at(4, 0.7);
  await page.mouse.down();
  await page.mouse.up();
});

if (wanted.includes("focus")) {
  await page.goto(`${SITE}/focus`);
  const start = page.getByRole("button", { name: /^start/i }).first();
  await start.waitFor();
  const task = page.getByLabel("Task", { exact: true }).first();
  if (await task.evaluate((el) => el.tagName === "SELECT")) await task.selectOption({ label: "Send the invoice" });
  else {
    await task.click();
    await page.getByRole("option", { name: "Send the invoice" }).click();
  }
  await sleep(1000);
  await record("focus", async (at) => {
    await at(1, -0.4);
    await moveTo(start);
    await at(1, 0.5);
    await page.mouse.down();
    await page.mouse.up();
    const finish = page.getByRole("button", { name: /hold to finish/i });
    await finish.waitFor();
    await at(2, -0.7);
    await page.clock.fastForward("25:00");
    shift += 25 * 60_000;
    tellServer();
    await moveTo(finish, 600);
    await at(2, 0.2);
    await page.mouse.down();
    await sleep(1900);
    await page.mouse.up();
  });
}

if (wanted.includes("sentence")) {
  await page.goto(`${SITE}/ai`);
  const box = page.getByRole("textbox").last();
  await box.waitFor();
  await sleep(1000);
  await record("sentence", async (at) => {
    await at(0, 0.6);
    await moveTo(box);
    await page.mouse.down();
    await page.mouse.up();
    await at(1, 0);
    const text = "Add a meeting tomorrow at 10: project review";
    const begin = Date.now();
    for (const [i, letter] of [...text].entries()) {
      await sleep(begin + (i * 3300) / text.length - Date.now());
      await page.keyboard.type(letter);
    }
    await at(2, 0);
    await page.keyboard.press("Enter");
    const card = page.getByRole("region", { name: /project review/i });
    await card.waitFor();
    const add = card.getByRole("button", { name: /add/i }).first();
    await at(4, -0.7);
    await moveTo(add, 800);
    await at(4, 0.6);
    await page.mouse.down();
    await page.mouse.up();
    await at(5, -0.55);
    await page.getByRole("link", { name: "Calendar" }).first().click();
    await page.getByText(/project review/i).filter({ visible: true }).first().waitFor();
  });
}

if (wanted.includes("look")) {
  await page.goto(`${SITE}/`);
  await page.getByText("Today's schedule").first().waitFor();
  await sleep(1500);
  const theme = page.getByRole("button", { name: /theme|light|cream/i }).first();
  await record("look", async (at) => {
    await at(0, 0.4);
    await moveTo(theme, 900);
    await at(1, 0.1);
    await page.mouse.down();
    await page.mouse.up();
  });
}
await browser.close();
