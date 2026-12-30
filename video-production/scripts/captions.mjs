// The captions: one for each spoken line, shown until the next one starts. Also writes the SRT and VTT files.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const script = JSON.parse(readFileSync(new URL("./narration.json", import.meta.url), "utf8"));
export const times = JSON.parse(readFileSync(new URL(`../audio/${script.voice}/times.json`, import.meta.url), "utf8"));
export const scenes = script.scenes.map((s) => s.id);
export const end = times.at(-1).end + 1.3;
const words = script.highlight.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
export const cues = times.map((line, i) => {
  const next = times[i + 1];
  const text = script.captions[line.text] ?? line.text;
  // The silence at the end of a voice file would keep a caption too long: stop a little before the next line.
  return { start: line.start, end: next ? Math.min(line.end + 0.25, next.start - 0.04) : line.end + 0.6, text, html: text.replace(new RegExp(`\\b(${words})\\b`, "g"), '<span class="gold">$1</span>') };
});
const stamp = (s, dot) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace(".", dot);
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL("../subtitles/final.srt", import.meta.url), cues.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n"));
  writeFileSync(new URL("../subtitles/final.vtt", import.meta.url), `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${c.text}\n`).join("\n")}`);
  console.log(`${cues.length} captions`);
}
