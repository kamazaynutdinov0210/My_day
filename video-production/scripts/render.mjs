// Turns the composition, the recordings and the voice into a video.
// Usage: node scripts/render.mjs preview|final [workers]      or: node scripts/render.mjs still <seconds>...
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cues, end, scenes, times } from "./captions.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(root, "../package.json"))("@playwright/test");
const script = JSON.parse(readFileSync(path.join(root, "scripts/narration.json"), "utf8"));
const [mode = "preview", ...rest] = process.argv.slice(2);
const FPS = mode === "final" ? 30 : 15;
const scale = mode === "preview" ? 0.5 : 1;
const out = path.join(root, "renders");
const parts = path.join(out, "parts");
mkdirSync(parts, { recursive: true });
const takes = Object.fromEntries(["day", "focus", "sentence", "look"].map((id) => [id, JSON.parse(readFileSync(path.join(root, "recordings", id, "frames.json"), "utf8"))]));
const browser = await chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] });
async function open() {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
  const page = await context.newPage();
  page.on("pageerror", (e) => { throw e; });
  await page.goto(pathToFileURL(path.join(root, "compositions/demo.html")).href);
  await page.evaluate((data) => window.setup(data), { times, scenes, cues, end, takes });
  return page;
}
const ffmpeg = (args, input) => spawn("ffmpeg", ["-v", "error", "-y", ...args], { stdio: [input ? "pipe" : "ignore", "inherit", "inherit"] });

if (mode === "still") {
  const page = await open();
  for (const t of rest.map(Number)) {
    await page.evaluate((s) => window.renderAt(s), t);
    await page.screenshot({ path: path.join(out, `still-${String(t).padStart(5, "0")}.png`) });
  }
} else {
  const total = Math.round(end * FPS);
  const workers = Number(rest[0] ?? 3);
  let done = 0;
  await Promise.all(Array.from({ length: workers }, async (_, w) => {
    const page = await open();
    const first = Math.round((total * w) / workers);
    const last = Math.round((total * (w + 1)) / workers);
    const video = ffmpeg(["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", mode === "final" ? "16" : "24", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", path.join(parts, `${w}.mp4`)], true);
    const closed = new Promise((ok, no) => video.on("close", (code) => (code ? no(new Error(`ffmpeg ${code}`)) : ok())));
    for (let f = first; f < last; f++) {
      await page.evaluate((s) => window.renderAt(s), f / FPS);
      const picture = await page.screenshot({ type: "jpeg", quality: 95 });
      if (!video.stdin.write(picture)) await new Promise((r) => video.stdin.once("drain", r));
      if (++done % 300 === 0) console.log(`${done} of ${total}`);
    }
    video.stdin.end();
    await closed;
  }));
  writeFileSync(path.join(parts, "list.txt"), Array.from({ length: workers }, (_, w) => `file '${w}.mp4'`).join("\n"));
  const voice = path.join(root, "audio", script.voice);
  const mix = `${times.map((t, i) => `[${i}]aresample=48000,adelay=${Math.round(t.start * 1000)}:all=1[a${i}]`).join(";")};${times.map((_, i) => `[a${i}]`).join("")}amix=inputs=${times.length}:normalize=0`;
  const inputs = times.flatMap((t) => ["-i", path.join(voice, t.file)]);
  // Measure first, then set the loudness: gain with a peak limiter keeps the voice natural.
  execFileSync("ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", `${mix},apad,atrim=0:${end.toFixed(3)}[o]`, "-map", "[o]", "-c:a", "pcm_f32le", path.join(parts, "voice.wav")]);
  const measure = (file) => { const r = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" }).stderr; const s = r.slice(r.lastIndexOf("Summary")); return { i: Number(s.match(/I:\s+(-?[\d.]+)/)[1]), peak: Number(s.match(/Peak:\s+(-?[\d.]+)/)[1]) }; };
  let gain = -14 - measure(path.join(parts, "voice.wav")).i;
  for (let turn = 0; turn < 4; turn++) {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", path.join(parts, "voice.wav"), "-af", `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=0.8:attack=2:release=60:level=0,aresample=48000`, path.join(parts, "loud.wav")]);
    const now = measure(path.join(parts, "loud.wav"));
    console.log(`loudness ${now.i} LUFS, peak ${now.peak} dB`);
    if (Math.abs(now.i + 14) < 0.2) break;
    gain += -14 - now.i;
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(parts, "list.txt"), "-i", path.join(parts, "loud.wav"), "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", path.join(out, `my-day-${mode}.mp4`)]);
  rmSync(parts, { recursive: true, force: true });
  console.log(`renders/my-day-${mode}.mp4`);
}
await browser.close();
