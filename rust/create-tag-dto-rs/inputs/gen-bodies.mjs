// Random POST /api/tags bodies for `rust-anything fuzz --generator`: prints `--inputs` lines
// for validateCreateTagBody from RUST_ANYTHING_SEED (count: RUST_ANYTHING_CASES, default 200).
// Strings mix emoji, variation selectors (U+FE0E/U+FE0F), joiners and CJK near the 20/40 limits;
// keys mix extra, integer-like and prototype-ish names in random order.
let seed = Number(process.env.RUST_ANYTHING_SEED ?? 1) >>> 0 || 1;
const rand = () => {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 4294967296;
};
const int = (n) => Math.floor(rand() * n);
const pick = (xs) => xs[int(xs.length)];
const PIECES = ['a', 'Z', ' ', '\u00e9', '\u4e2d', '\u{1F600}', '\uFE0F', '\uFE0E', '\u2764', '\u200D',
  '\u{1F1FA}', '\u0301', '\u{20000}', '\t', '\u0000', '#', '0'];
const str = (max) => {
  const n = rand() < 0.5 ? max - 3 + int(7) : int(max + 8);
  let s = '';
  for (let i = 0; i < n; i++) s += pick(PIECES);
  return s;
};
const OTHER = [null, 0, 1, -1.5, true, false, [], ['a'], {}, { a: 1 }, { $undefined: true }, '', 1e21];
const KEYS = ['extra', 'Name', 'id', '0', '1', '2', '10', '01', '-1', '4294967294', '4294967295', 'a.b',
  '', '\u{1F600}', '__proto__', 'prototype', 'constructor', 'toString', 'valueOf', 'hasOwnProperty',
  '__lookupSetter__', 'propertyIsEnumerable', 'toLocaleString', 'isPrototypeOf', '$num', 'size'];
const value = () => (rand() < 0.6 ? str(10) : pick(OTHER));
const body = () => {
  const r = rand();
  if (r < 0.04) return null;
  if (r < 0.07) return { $undefined: true };
  if (r < 0.12) return Array.from({ length: int(4) }, value);
  if (r < 0.16) return pick(['x', 0, 7, true, '']);
  const entries = [];
  if (rand() < 0.9) entries.push(['name', rand() < 0.8 ? str(40) : pick(OTHER)]);
  if (rand() < 0.5) entries.push(['color', rand() < 0.75 ? str(20) : pick(OTHER)]);
  if (rand() < 0.35) for (let i = int(3) + 1; i > 0; i--) entries.push([pick(KEYS), value()]);
  for (let i = entries.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [entries[i], entries[j]] = [entries[j], entries[i]];
  }
  // JSON text, so "__proto__" stays an own key; a lone "$..." key is escaped as the bridge does.
  const text = `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',')}}`;
  return entries.length === 1 && entries[0][0] === '$num' ? `{"$object":${text}}` : text;
};
const cases = Number(process.env.RUST_ANYTHING_CASES ?? 200);
const out = [];
for (let i = 0; i < cases; i++) {
  const b = body();
  out.push(`{"fn":"validateCreateTagBody","args":[${typeof b === 'string' && b.startsWith('{') ? b : JSON.stringify(b)}]}`);
}
process.stdout.write(out.join('\n') + '\n');
