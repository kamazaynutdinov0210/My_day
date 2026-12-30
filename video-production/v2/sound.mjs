// Makes the music and the sound effects from plain arithmetic: no samples, no other person's work, no licence needed.
// Then mixes them with the voice. Music goes quieter while the voice speaks.
// Usage: node v2/sound.mjs   writes audio/v2/{music,effects,voice}.wav and renders/v2/mix.wav
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { effects, times } from "./timeline.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const audio = path.join(root, "audio/v2");
const renders = path.join(root, "renders/v2");
mkdirSync(renders, { recursive: true });
const RATE = 48000;
const N = Math.ceil(times.end * RATE);
const BEAT = 0.6; // 100 beats a minute
const TAU = Math.PI * 2;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
const scene = (id) => times.scenes.find((s) => s.id === id);
let seed = 7;
const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
const track = () => [new Float32Array(N), new Float32Array(N)];

/** Adds one sound: `fn(t, i)` gives the sample, pan is -1 left to 1 right. */
function put(out, at, length, gain, pan, fn) {
  const first = Math.round(at * RATE);
  const l = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < length * RATE; i++) {
    const n = first + i;
    if (n < 0 || n >= N) continue;
    const v = fn(i / RATE, i);
    out[0][n] += v * l;
    out[1][n] += v * r;
  }
}
/** An echo that wanders between left and right, and a short room made of four echoes. */
function space(out, wet) {
  const d = Math.round(BEAT * 0.75 * RATE);
  for (let n = d; n < N; n++) { out[0][n] += out[1][n - d] * wet; out[1][n] += out[0][n - d] * wet; }
}
function softer(out, cutoff) {
  const a = 1 - Math.exp((-TAU * cutoff) / RATE);
  for (const side of out) { let y = 0; for (let n = 0; n < N; n++) { y += a * (side[n] - y); side[n] = y; } }
}

// ---- Music: four warm chords, eight beats each. It grows with the story.
const CHORDS = [[53, 60, 64, 69], [57, 60, 64, 67], [48, 60, 64, 67], [55, 59, 62, 69]]; // F, Am, C, G
const pads = track(), pluck = track(), low = track(), drums = track();
const bar = BEAT * 8;
const reveal = scene("reveal").start, quiet = scene("private").start, inside = scene("inside").start, proof = scene("proof").start, close = scene("close").start;
/** How full the music is: 0 only chords, 1 with plucks, 2 with the beat. */
const fullness = (t) => (t < scene("pieces").start ? 1 : t < reveal ? 0 : t < quiet ? 2 : t < inside ? 0 : t < close ? 2 : 1);
for (let b = 0; b * bar < times.end; b++) {
  const chord = CHORDS[b % 4];
  const at = b * bar;
  for (const [k, note] of chord.entries()) for (const [detune, pan] of [[-0.06, -0.6], [0.06, 0.6]]) {
    const f = hz(note + detune);
    put(pads, at - 0.5, bar + 1.6, 0.05, pan, (t) => {
      const env = Math.min(1, t / 1.2) * Math.min(1, Math.max(0, (bar + 1.6 - t) / 1.6));
      const wave = Math.sin(TAU * f * t) + 0.42 * Math.sin(TAU * 2 * f * t + k) + 0.18 * Math.sin(TAU * 3 * f * t);
      return wave * env * (0.85 + 0.15 * Math.sin(TAU * 0.18 * t + k));
    });
  }
}
for (let i = 0; i * BEAT * 0.5 < times.end - 3; i++) {
  const t0 = i * BEAT * 0.5;
  const full = fullness(t0);
  const chord = CHORDS[Math.floor(t0 / bar + 1e-6) % 4];
  const step = i % 16;
  if (full >= 1 && [0, 3, 6, 8, 11, 14].includes(step)) {
    const note = chord[[1, 2, 3, 2, 3, 1][[0, 3, 6, 8, 11, 14].indexOf(step)]] + 12;
    const f = hz(note);
    put(pluck, t0, 1.1, 0.13, step % 4 ? 0.35 : -0.35, (t) => Math.min(1, t / 0.004) * (Math.exp(-t * 5) * Math.sin(TAU * f * t) + 0.35 * Math.exp(-t * 11) * Math.sin(TAU * 2 * f * t)));
  }
  if (full === 2) {
    if (step % 4 === 0) {
      put(drums, t0, 0.32, 0.3, 0, (t) => Math.sin(TAU * (46 * t + 5.2 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 11) * Math.min(1, t / 0.002));
      const f = hz(chord[0] - (chord[0] > 52 ? 12 : 0));
      put(low, t0, 0.95, 0.17, 0, (t) => Math.min(1, t / 0.02) * Math.exp(-t * 2.2) * (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * 2 * f * t)));
    }
    if (step % 4 === 2) { let last = 0; put(drums, t0, 0.07, 0.035, 0.25, (t) => { const v = noise(); const high = v - last; last = v; return high * Math.exp(-t * 75); }); }
  }
}
softer(pads, 1500);
space(pluck, 0.34);
const music = track();
for (let n = 0; n < N; n++) {
  const t = n / RATE;
  const edge = Math.min(1, t / 0.25) * Math.min(1, Math.max(0, (times.end - t) / 2.8));
  for (const s of [0, 1]) music[s][n] = (pads[s][n] * 1.2 + pluck[s][n] + low[s][n] + drums[s][n]) * edge;
}

// ---- Effects: small, soft and tuned to the chords.
const fx = track();
const SOUND = {
  click: (at) => put(fx, at, 0.05, 0.2, 0.05, (t) => (noise() * 0.4 + Math.sin(TAU * 1900 * t)) * Math.exp(-t * 130)),
  key: (at) => put(fx, at, 0.03, 0.035 + 0.02 * Math.abs(noise()), noise() * 0.2, (t) => (noise() * 0.7 + Math.sin(TAU * 900 * t)) * Math.exp(-t * 210)),
  done: (at) => { for (const [i, note] of [76, 81, 84].entries()) put(fx, at + i * 0.075, 1.2, 0.12, -0.2 + i * 0.2, (t) => Math.min(1, t / 0.003) * Math.exp(-t * 4.6) * (Math.sin(TAU * hz(note) * t) + 0.2 * Math.sin(TAU * 2 * hz(note) * t))); },
  soft: (at) => put(fx, at, 0.7, 0.08, 0, (t) => Math.min(1, t / 0.004) * Math.exp(-t * 7) * Math.sin(TAU * hz(79) * t)),
  whoosh: (at) => { let y = 0; let z = 0; put(fx, at - 0.35, 0.9, 0.5, 0, (t) => { const k = t / 0.9; const c = 0.015 + 0.09 * Math.sin(Math.PI * k) ** 2; y += c * (noise() - y); z += c * (y - z); return (y - z) * Math.sin(Math.PI * k) ** 2; }); },
  deep: (at) => put(fx, at, 1.6, 0.34, 0, (t) => Math.min(1, t / 0.006) * Math.exp(-t * 2.8) * Math.sin(TAU * (41 * t + 3 * (1 - Math.exp(-t * 9))))),
  fill: (at, length) => put(fx, at, length, 0.05, 0, (t) => Math.min(1, t / 0.2) * Math.min(1, (length - t) / 0.05) * Math.sin(TAU * (220 * t + (110 * t * t) / length))),
};
for (const [name, at, extra] of effects) SOUND[name](at, extra);

function save(name, sides) {
  const count = sides.length;
  const b = Buffer.alloc(44 + N * 4 * count);
  b.write("RIFF", 0); b.writeUInt32LE(36 + N * 4 * count, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(3, 20); b.writeUInt16LE(count, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4 * count, 28); b.writeUInt16LE(4 * count, 32); b.writeUInt16LE(32, 34);
  b.write("data", 36); b.writeUInt32LE(N * 4 * count, 40);
  for (let n = 0; n < N; n++) for (let s = 0; s < count; s++) b.writeFloatLE(sides[s][n], 44 + (n * count + s) * 4);
  writeFileSync(path.join(audio, name), b);
}
save("music.wav", music);
save("effects.wav", fx);

const run = (args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const measure = (file) => {
  const text = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const end = text.slice(text.lastIndexOf("Summary"));
  return { loud: Number(end.match(/I:\s+(-?[\d.]+)/)[1]), peak: Number(end.match(/Peak:\s+(-?[\d.]+)/)[1]) };
};
const lines = times.files.flatMap((f) => ["-i", path.join(audio, f.file)]);
const placed = times.files.map((f, i) => `[${i}]aresample=48000,adelay=${Math.round(f.start * 1000)}:all=1[v${i}]`).join(";");
// The voice on its own: rumble removed, a little warmth and clearness, gentle levelling.
run([...lines, "-filter_complex", `${placed};${times.files.map((_, i) => `[v${i}]`).join("")}amix=inputs=${times.files.length}:normalize=0,highpass=f=75,equalizer=f=180:t=q:w=1:g=1.5,equalizer=f=3600:t=q:w=1.2:g=2,acompressor=threshold=0.09:ratio=2.5:attack=8:release=140:makeup=1.6,apad,atrim=0:${times.end}[o]`, "-map", "[o]", "-c:a", "pcm_f32le", path.join(audio, "voice.wav")]);
const level = (name, target) => (target - measure(path.join(audio, name)).loud).toFixed(2);
const mixed = path.join(audio, "mixed.wav");
run(["-i", path.join(audio, "voice.wav"), "-i", path.join(audio, "music.wav"), "-i", path.join(audio, "effects.wav"), "-filter_complex",
  `[0]volume=${level("voice.wav", -16)}dB,aformat=channel_layouts=stereo,asplit[v][key];[1]volume=${level("music.wav", -24)}dB[m];[m][key]sidechaincompress=threshold=0.03:ratio=2:attack=80:release=700[duck];[2]volume=-3dB[e];[v][duck][e]amix=inputs=3:normalize=0[o]`,
  "-map", "[o]", "-c:a", "pcm_f32le", mixed]);
let gain = -14 - measure(mixed).loud;
const mix = path.join(renders, "mix.wav");
for (let turn = 0; turn < 6; turn++) {
  run(["-i", mixed, "-af", `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=0.78:attack=3:release=80:level=0,aresample=48000`, "-c:a", "pcm_s24le", mix]);
  const now = measure(mix);
  console.log(`mix ${now.loud} LUFS, peak ${now.peak} dB`);
  if (Math.abs(now.loud + 14) < 0.15) break;
  gain += (-14 - now.loud) * 1.2;
}
run(["-i", path.join(audio, "voice.wav"), "-af", `volume=${level("voice.wav", -16)}dB,alimiter=limit=0.8:level=0`, "-c:a", "pcm_s16le", path.join(renders, "voice-over.wav")]);
