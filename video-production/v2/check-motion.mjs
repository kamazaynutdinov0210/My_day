// Measures how even the camera moves: follows one piece of still text through rendered pictures and compares
// its place with the place it should have. Usage: node v2/check-motion.mjs [zoom names], for example: clock-in calendar
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beats, home, languages, shots, takes, times, words } from "./timeline.mjs";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(root, "../package.json"))("@playwright/test");
const browser = await chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
await page.goto(pathToFileURL(path.join(root, "v2/film.html")).href);
await page.evaluate((d) => window.setup(d), { times, shots, takes, words, beats, languages, home, tests: [["a", 1], ["b", 1], ["c", 1], ["d", 1]] });
const eye = await browser.newPage();
const key = (id, i) => shots[id].cam[i][0];
const number = [590, 256, 722, 298]; // "2 of 7" on the home page
const clock = [540, 265, 795, 345]; // "00:00" on the focus page
const zooms = {
  "open-in": [key("open", 1), key("open", 2), "open", number],
  "open-out": [key("open", 4) - 1.75, key("open", 4), "open", number],
  arc: [key("reveal", 2), key("reveal", 3), "reveal", number],
  "clock-in": [key("focus", 0), key("focus", 1), "focus", clock],
  "clock-to-card": [key("focus", 2), key("focus", 2) + 0.9, "focus", clock],
  calendar: [key("ask", 6), key("ask", 7), "ask", [250, 68, 550, 96]], // the dates above the week
};
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(zooms);
for (const name of names) {
  const [from, to, id, box] = zooms[name];
  const off = [];
  for (let t = from; t < to; t += 1 / 30) {
    const cam = await page.evaluate(async ([s, n]) => { await window.renderAt(s); return camera(D.shots[n].cam, s); }, [t, id]);
    const at = (x, y) => [(x - cam.c[0]) * cam.s + 960, (y - cam.c[1]) * cam.s + 540];
    const [x, y] = at(box[0], box[1]), [x2, y2] = at(box[2], box[3]);
    const shot = (await page.screenshot({ type: "png" })).toString("base64");
    const mid = await eye.evaluate(async ([data, x, y, w, h]) => {
      const im = new Image(); im.src = `data:image/png;base64,${data}`; await im.decode();
      const c = document.createElement("canvas"); c.width = 1920; c.height = 1080; const g = c.getContext("2d"); g.drawImage(im, 0, 0);
      const X = Math.round(x), Y = Math.round(y), W = Math.round(w), H = Math.round(h); const d = g.getImageData(X, Y, W, H).data;
      let m = 0, mx = 0, my = 0;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const v = Math.max(0, d[(j * W + i) * 4 + 2] - 110); m += v; mx += v * (i + 0.5); my += v * (j + 0.5); }
      return [X + mx / m, Y + my / m];
    }, [shot, x, y, x2 - x, y2 - y]);
    off.push([(mid[0] - 960) / cam.s + cam.c[0], (mid[1] - 540) / cam.s + cam.c[1], cam.s]);
  }
  const mean = [0, 1].map((k) => off.reduce((n, o) => n + o[k], 0) / off.length);
  const worst = [0, 1].map((k) => Math.max(...off.map((o) => Math.abs(o[k] - mean[k]) * o[2])));
  console.log(`${name}, ${from.toFixed(1)}-${to.toFixed(1)} s: ${off.length} pictures, zoom ${off[0][2].toFixed(2)} to ${off.at(-1)[2].toFixed(2)}, largest distance from the ideal line: ${worst.map((v) => v.toFixed(2)).join(" / ")} pixels (sideways / up)`);
}
await browser.close();
