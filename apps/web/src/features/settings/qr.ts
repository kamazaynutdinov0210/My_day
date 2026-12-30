/**
 * Draws QR codes in the page itself: what is in them (the key for two-step sign-in) must not reach another service.
 * After ISO/IEC 18004, as far as it is needed here: bytes, error correction level M, sizes 1 to 25.
 * Bigger sizes have squares too fine for a camera to read from a screen.
 */

/** For each size: how many error correction bytes a block has, and how many blocks there are. */
const CHECK_BYTES = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21];

/** Patterns that turn some of the data squares around, so that no big plain areas are left. */
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The squares, row by row, true for dark; null when `text` is too long. The empty edge around them is up to the caller. */
export function qrCode(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  for (let size = 1; size <= BLOCKS.length; size++) {
    const free = marks(size, 0).flat().filter((square) => square === null).length;
    const room = Math.floor(free / 8) - CHECK_BYTES[size - 1]! * BLOCKS[size - 1]!;
    if (bytes.length + (size < 10 ? 2 : 3) > room) continue;

    const content = withChecks(packed(bytes, size, room), size);
    const drawings = MASKS.map((_, mask) => fill(marks(size, mask), content, mask));
    const costs = drawings.map(cost);
    return drawings[costs.indexOf(Math.min(...costs))]!;
  }
  return null;
}

/** The marks a code of this size has for the camera, and the note which mask it uses. Null is left for data. */
function marks(size: number, mask: number): (boolean | null)[][] {
  const side = 17 + 4 * size;
  // Two dotted lines give the camera the raster.
  const grid = Array.from({ length: side }, (_, y) => Array.from({ length: side }, (_, x) => (x === 6 || y === 6 ? (x + y) % 2 === 0 : null)));
  const set = (x: number, y: number, dark: boolean) => {
    if (grid[y]?.[x] !== undefined) grid[y]![x] = dark;
  };
  const target = (cx: number, cy: number, radius: number, light: number[]) => {
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) set(cx + x, cy + y, !light.includes(Math.max(Math.abs(x), Math.abs(y))));
  };

  // Big targets in three corners, small ones spread evenly between them.
  target(3, 3, 4, [2, 4]);
  target(side - 4, 3, 4, [2, 4]);
  target(3, side - 4, 4, [2, 4]);
  const gaps = Math.floor(size / 7) + 1;
  const step = 2 * Math.ceil((side - 13) / gaps / 2);
  const centers = [6, ...Array.from({ length: gaps }, (_, i) => side - 7 - step * (gaps - 1 - i))];
  for (const x of size > 1 ? centers : []) {
    for (const y of centers) {
      const corner = Math.min(x, y) === 6 && [6, side - 7].includes(Math.max(x, y));
      if (!corner) target(x, y, 2, [1]);
    }
  }

  // The number of the mask, twice. (The two bits for level M in front of it are 0.)
  const note = protect(mask << 10, 0x537) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const dark = ((note >> i) & 1) === 1;
    set(8, i < 6 ? i : i < 8 ? i + 1 : side - 15 + i, dark);
    set(i < 8 ? side - 1 - i : i === 8 ? 7 : 14 - i, 8, dark);
  }
  set(8, side - 8, true);

  // Bigger codes also say their size, twice.
  if (size >= 7) {
    const info = protect(size << 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const [a, b, dark] = [side - 11 + (i % 3), Math.floor(i / 3), ((info >> i) & 1) === 1];
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  return grid;
}

/** Fills the free low bits of `value` with a check: what is left after dividing it by `divisor`, bit by bit without carrying. */
function protect(value: number, divisor: number): number {
  let rest = value;
  while (Math.clz32(rest) <= Math.clz32(divisor)) rest ^= divisor << (Math.clz32(divisor) - Math.clz32(rest));
  return value | rest;
}

/** The kind of content (4: bytes), its length, the content, an end mark (0) and filling up to `room`. */
function packed(bytes: number[], size: number, room: number): number[] {
  const hex = (value: number, digits: number) => value.toString(16).padStart(digits, "0");
  const digits = `4${hex(bytes.length, size < 10 ? 2 : 4)}${bytes.map((byte) => hex(byte, 2)).join("")}0`;
  const data = digits.match(/../g)!.map((pair) => parseInt(pair, 16));
  for (let filler = 0xec; data.length < room; filler ^= 0xec ^ 0x11) data.push(filler);
  return data;
}

/** Cuts the data into blocks, adds the check bytes of each, and mixes the blocks: a scratch then hurts each of them only a little. */
function withChecks(data: number[], size: number): number[] {
  const count = BLOCKS[size - 1]!;
  const short = Math.floor(data.length / count);
  const shorts = count - (data.length % count);
  const blocks = Array.from({ length: count }, (_, i) => {
    const start = i * short + Math.max(0, i - shorts);
    return data.slice(start, start + short + (i < shorts ? 0 : 1));
  });
  const mixed = (parts: number[][]) => parts.at(-1)!.flatMap((_, i) => parts.flatMap((part) => part[i] ?? []));
  return [...mixed(blocks), ...mixed(blocks.map((block) => checkBytes(block, CHECK_BYTES[size - 1]!)))];
}

/** Reed–Solomon: with these bytes a reader repairs what it could not see. */
function checkBytes(data: number[], count: number): number[] {
  let divisor = [1];
  for (let i = 0, root = 1; i < count; i++, root = times(root, 2)) divisor = [...divisor, 0].map((c, j) => c ^ times(divisor[j - 1] ?? 0, root));
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i]!;
    divisor.forEach((c, j) => (rest[i + j]! ^= times(c, lead)));
  }
  return rest.slice(data.length);
}

/** Multiplication in the number field of QR codes, where every result fits into a byte again. */
function times(a: number, b: number): number {
  let product = 0;
  for (let bit = 128; bit; bit >>= 1) {
    product = (product << 1) ^ (product & 128 ? 0x11d : 0);
    if (b & bit) product ^= a;
  }
  return product;
}

/** Lays the bits out in columns two squares wide, up and down in turn, from the right to the left. */
function fill(grid: (boolean | null)[][], content: number[], mask: number): boolean[][] {
  const side = grid.length;
  let bit = 0;
  let up = true;
  for (let right = side - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right--; // The dotted line.
    for (let i = 0; i < side; i++) {
      const y = up ? side - 1 - i : i;
      for (const x of [right, right - 1]) {
        if (grid[y]![x] !== null) continue;
        const dark = ((content[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1;
        grid[y]![x] = (dark === 1) !== MASKS[mask]!(x, y);
        bit++;
      }
    }
  }
  return grid as boolean[][];
}

/** How hard a drawing is to read: long plain lines, plain 2 × 2 areas, lines that look like a corner target, more dark than light. */
function cost(rows: boolean[][]): number {
  const lines = [...rows, ...rows.map((_, x) => rows.map((row) => row[x]!))].map((line) => line.map(Number).join(""));
  let sum = 0;
  for (const line of lines) {
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) sum += run.length - 2;
    sum += 40 * (line.match(/(?=10111010000|00001011101)/g) ?? []).length;
  }
  for (let y = 1; y < rows.length; y++) {
    for (let x = 1; x < rows.length; x++) {
      const dark = rows[y]![x];
      if (rows[y]![x - 1] === dark && rows[y - 1]![x] === dark && rows[y - 1]![x - 1] === dark) sum += 3;
    }
  }
  const share = rows.flat().filter(Boolean).length / rows.length ** 2;
  return sum + 10 * Math.floor(Math.abs(share - 0.5) * 20);
}
