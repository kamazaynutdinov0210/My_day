// Writes the subtitle files from the measured times of the spoken sentences.
import { mkdirSync, writeFileSync } from "node:fs";
import { times } from "./timeline.mjs";
const written = {
  "Add a meeting tomorrow at ten: project review.": "“Add a meeting tomorrow at 10: project review.”",
  "Eight hundred and fourteen automatic tests say yes.": "814 automatic tests say yes.",
};
// Very short sentences next to each other share one subtitle, so that nothing flashes.
const cues = [];
for (const l of times.lines) {
  const text = written[l.text] ?? l.text;
  const last = cues.at(-1);
  if (last && last.scene === l.scene && l.start - last.end < 0.6 && last.end - last.start < 1.7 && (last.text + text).length < 74) Object.assign(last, { end: l.end, text: `${last.text} ${text}` });
  else cues.push({ scene: l.scene, start: l.start, end: l.end, text });
}
cues.forEach((c, i) => { c.end = Math.min(Math.max(c.end + 0.3, c.start + 1.1), (cues[i + 1]?.start ?? times.end) - 0.05); });
const lines = (s) => { if (s.length <= 42) return s; const at = [...s.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - s.length / 2) - Math.abs(b - s.length / 2))[0]; return `${s.slice(0, at)}\n${s.slice(at + 1)}`; };
const stamp = (s, dot) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace(".", dot);
const folder = new URL("../subtitles/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("my-day-film.srt", folder), cues.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${lines(c.text)}\n`).join("\n"));
writeFileSync(new URL("my-day-film.vtt", folder), `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${lines(c.text)}\n`).join("\n")}`);
console.log(cues.length, "subtitles; shortest", Math.min(...cues.map((c) => c.end - c.start)).toFixed(2), "s; longest line", Math.max(...cues.flatMap((c) => lines(c.text).split("\n").map((x) => x.length))), "letters; overlaps", cues.filter((c, i) => cues[i + 1] && c.end > cues[i + 1].start).length);
