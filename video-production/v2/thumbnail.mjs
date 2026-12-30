// Draws the YouTube thumbnail, 1280x720, from a real picture of the app. Usage: node v2/thumbnail.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(root, "../package.json"))("@playwright/test");
const { frames } = JSON.parse(readFileSync(path.join(root, "recordings/v2/open/take.json"), "utf8"));
const shot = frames.filter(([t]) => t < 8).at(-1)[1];
const file = path.join(root, "renders/v2/thumbnail.html");
mkdirSync(path.dirname(file), { recursive: true });
const font = (w) => `@font-face{font-family:Inter;font-weight:${w};src:url("../../../apps/web/node_modules/@fontsource/inter/files/inter-latin-${w}-normal.woff2")}`;
writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${font(700)}${font(600)}*{margin:0;box-sizing:border-box}body{width:1280px;height:720px;overflow:hidden;position:relative;background:radial-gradient(900px 700px at 78% 45%,#4a3a10,#090909 75%);color:#fff;font-family:Inter}
.back{position:absolute;inset:0;perspective:1700px}.app{position:absolute;left:470px;top:92px;width:1080px;height:607px;border-radius:16px;overflow:hidden;transform:rotateY(-20deg) rotateX(5deg) rotateZ(1.5deg);transform-origin:0 50%;box-shadow:0 40px 110px #000,0 0 0 2px #6b5a22}.app img{width:1500px;position:absolute;left:-180px;top:-10px}
h1{position:absolute;left:58px;top:212px;font-size:122px;line-height:.98;letter-spacing:-.045em;text-shadow:0 4px 40px #090909,0 0 90px #090909}b{color:#F5C542}.logo{position:absolute;left:62px;top:62px;width:92px}.name{position:absolute;left:176px;top:81px;font-size:46px;font-weight:700;letter-spacing:-.02em}.shade{position:absolute;inset:0;background:linear-gradient(90deg,#090909 28%,rgba(9,9,9,.55) 45%,transparent 60%)}</style>
<div class="back"><div class="app"><img src="../../recordings/v2/open/${shot}"></div></div><div class="shade"></div><img class="logo" src="../../../apps/desktop/build/icon-512.png"><p class="name">My Day</p><h1>Your<br>whole day.<br><b>One page.</b></h1>`);
const browser = await chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(pathToFileURL(file).href);
await page.evaluate(() => document.fonts.ready);
mkdirSync(path.join(root, "thumbnails"), { recursive: true });
await page.screenshot({ path: path.join(root, "thumbnails/my-day-film.png") });
await browser.close();
