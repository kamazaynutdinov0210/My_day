// Speaks v2/narration.json. Sentences that belong together are spoken in one breath, so the melody stays natural;
// the pauses inside are then found in the sound. Writes audio/v2/*.wav and audio/v2/times.json.
// Usage: node v2/voice.mjs [voice]     node v2/voice.mjs --pauses keeps the sounds and only applies new pauses between scenes
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = JSON.parse(readFileSync(path.join(root, "v2/narration.json"), "utf8"));
const voice = process.argv[2] ?? script.voice;
const out = path.join(root, "audio/v2");
mkdirSync(out, { recursive: true });
const onBeat = (t) => Math.ceil(t / 0.6 - 0.05) * 0.6;
if (process.argv[2] === "--pauses") {
  const file = path.join(out, "times.json");
  const old = JSON.parse(readFileSync(file, "utf8"));
  const next = { end: 0, scenes: [], lines: [], files: [] };
  let begin = 0;
  for (const scene of script.scenes) {
    const sounds = old.files.filter((f) => f.file.startsWith(`${scene.id}-`));
    const by = begin + scene.lead - sounds[0].start;
    const last = sounds.at(-1);
    const length = (readFileSync(path.join(out, last.file)).length - 44) / 2 / 24000;
    next.files.push(...sounds.map((f) => ({ ...f, start: +(f.start + by).toFixed(3) })));
    next.lines.push(...old.lines.filter((l) => l.scene === scene.id).map((l) => ({ ...l, start: +(l.start + by).toFixed(3), end: +(l.end + by).toFixed(3) })));
    const finish = onBeat(last.start + by + length + scene.tail);
    next.scenes.push({ id: scene.id, start: +begin.toFixed(3), end: +finish.toFixed(3) });
    begin = finish;
  }
  next.end = +begin.toFixed(3);
  writeFileSync(file, JSON.stringify(next, null, 1));
  for (const s of next.scenes) console.log(s.id, s.start, s.end);
  process.exit();
}
const { env } = await import("@huggingface/transformers");
const { KokoroTTS } = await import("kokoro-js");
env.allowRemoteModels = false;
env.localModelPath = path.join(root, "models");
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });

/** Where the sound is louder than a whisper, in steps of 10 ms. */
function loud(samples, rate) {
  const step = Math.round(rate / 100);
  return Array.from({ length: Math.floor(samples.length / step) }, (_, i) => {
    let sum = 0;
    for (let j = i * step; j < (i + 1) * step; j++) sum += samples[j] ** 2;
    return Math.sqrt(sum / step) > 0.008;
  });
}
const lines = [];
const files = [];
const scenes = [];
let at = 0;
for (const scene of script.scenes) {
  const from = at;
  at += scene.lead;
  for (const [i, sentences] of scene.parts.entries()) {
    const { audio, sampling_rate: rate } = await tts.generate(sentences.join(" "), { voice, speed: script.speed });
    const on = loud(audio, rate);
    const first = Math.max(0, on.indexOf(true) - 3);
    const last = Math.min(on.length, on.lastIndexOf(true) + 12);
    // The longest silences are the borders between the sentences.
    const quiet = [];
    for (let k = first, begin = -1; k <= last; k++) {
      if (!on[k] && begin < 0) begin = k;
      if (on[k] && begin >= 0) { quiet.push([begin, k]); begin = -1; }
    }
    const borders = quiet.filter(([a]) => a > first + 10).sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, sentences.length - 1).sort((a, b) => a[0] - b[0]);
    const cut = audio.slice((first * rate) / 100, (last * rate) / 100);
    const fade = Math.round(rate * 0.02);
    for (let k = 0; k < fade; k++) { cut[k] *= k / fade; cut[cut.length - 1 - k] *= k / fade; }
    const file = `${scene.id}-${i + 1}.wav`;
    writeFileSync(path.join(out, file), wav(cut, rate));
    files.push({ file, start: +at.toFixed(3) });
    sentences.forEach((text, n) => lines.push({ scene: scene.id, text, start: +(at + ((n ? borders[n - 1][1] : first + 3) - first) / 100).toFixed(3), end: +(at + ((borders[n]?.[0] ?? last - 12) - first) / 100).toFixed(3) }));
    at += cut.length / rate + (i + 1 < scene.parts.length ? scene.gap : 0);
  }
  // Every scene ends on a beat of the music (100 beats a minute).
  at = onBeat(at + scene.tail);
  scenes.push({ id: scene.id, start: +from.toFixed(3), end: +at.toFixed(3) });
}
writeFileSync(path.join(out, "times.json"), JSON.stringify({ end: +at.toFixed(3), scenes, lines, files }, null, 1));
const words = lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0);
console.log(`${lines.length} sentences, ${words} words, ${at.toFixed(1)} s`);
for (const s of scenes) console.log(s.id, s.start, s.end);

function wav(samples, rate) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}
