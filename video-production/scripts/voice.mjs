// Speaks narration.json with the stock Kokoro voice, one file for each line, and writes the exact times.
// Usage: node scripts/voice.mjs [voice] [scene ids, comma separated]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
env.allowRemoteModels = false; // Only the model that was downloaded and checked.
env.localModelPath = path.join(root, "models");
const script = JSON.parse(readFileSync(path.join(root, "scripts/narration.json"), "utf8"));
const voice = process.argv[2] ?? script.voice;
const only = process.argv[3]?.split(",");
const LINE_GAP = 0.28;
const SCENE_GAP = 0.7;

const out = path.join(root, "audio", voice);
mkdirSync(out, { recursive: true });
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
const times = [];
let at = 0.5;
for (const scene of script.scenes.filter((s) => !only || only.includes(s.id))) {
  for (const [i, text] of scene.lines.entries()) {
    const audio = await tts.generate(text, { voice, speed: script.speed });
    const file = `${scene.id}-${i + 1}.wav`;
    await audio.save(path.join(out, file));
    const length = audio.audio.length / audio.sampling_rate;
    times.push({ scene: scene.id, text, file, start: +at.toFixed(3), end: +(at + length).toFixed(3) });
    at += length + LINE_GAP;
  }
  at += SCENE_GAP - LINE_GAP;
}
writeFileSync(path.join(out, "times.json"), JSON.stringify(times, null, 1));
const words = times.reduce((n, t) => n + t.text.split(/\s+/).length, 0);
console.log(`${times.length} lines, ${words} words, ${at.toFixed(1)} s, ${Math.round((words / at) * 60)} words a minute`);
