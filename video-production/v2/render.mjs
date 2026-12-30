// Renders the film. Usage: node v2/render.mjs preview|final [workers]   or   node v2/render.mjs still <seconds>...
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beats, home, languages, shots, takes, times, words } from "./timeline.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(root, "../package.json"))("@playwright/test");
const [mode = "preview", ...rest] = process.argv.slice(2);
const FPS = 30;
const out = path.join(root, "renders/v2");
const parts = path.join(out, `parts-${mode}`);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] });
const data = { times, shots, takes, words, beats, languages, home, tests: [["App server", 394], ["Screens", 337], ["Windows program", 71], ["Reminders", 12]] };
async function open() {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: mode === "preview" ? 0.5 : 1 });
  const page = await context.newPage();
  page.on("pageerror", (e) => { console.error(e); process.exit(1); });
  await page.goto(pathToFileURL(path.join(root, "v2/film.html")).href);
  await page.evaluate((d) => window.setup(d), data);
  return page;
}
if (mode === "still") {
  const page = await open();
  for (const t of rest.map(Number)) {
    await page.evaluate((s) => window.renderAt(s), t);
    await page.screenshot({ path: path.join(out, `still-${t.toFixed(2).padStart(6, "0")}.png`) });
  }
} else {
  mkdirSync(parts, { recursive: true });
  const total = Math.round(times.end * FPS);
  const workers = Number(rest[0] ?? 4);
  let done = 0;
  await Promise.all(Array.from({ length: workers }, async (_, w) => {
    const page = await open();
    const first = Math.round((total * w) / workers);
    const last = Math.round((total * (w + 1)) / workers);
    const video = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", mode === "final" ? "slow" : "veryfast", "-crf", mode === "final" ? "15" : "23", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", path.join(parts, `${w}.mp4`)], { stdio: ["pipe", "inherit", "inherit"] });
    const closed = new Promise((ok, no) => video.on("close", (code) => (code ? no(new Error(`ffmpeg ${code}`)) : ok())));
    for (let f = first; f < last; f++) {
      await page.evaluate((s) => window.renderAt(s), f / FPS);
      if (!video.stdin.write(await page.screenshot({ type: "jpeg", quality: 97 }))) await new Promise((r) => video.stdin.once("drain", r));
      if (++done % 500 === 0) console.log(`${done} of ${total}`);
    }
    video.stdin.end();
    await closed;
  }));
  writeFileSync(path.join(parts, "list.txt"), Array.from({ length: workers }, (_, w) => `file '${w}.mp4'`).join("\n"));
  const file = path.join(out, `my-day-film-${mode}.mp4`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(parts, "list.txt"), "-i", path.join(out, "mix.wav"), "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", file]);
  rmSync(parts, { recursive: true, force: true });
  console.log(file);
}
await browser.close();
