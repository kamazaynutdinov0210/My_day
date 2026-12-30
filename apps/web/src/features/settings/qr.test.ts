import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { qrCode } from "./qr";

const draw = (text: string) => qrCode(text)!.map((row) => row.map((dark) => (dark ? "#" : ".")).join(""));
const NUMBERS = Array.from({ length: 400 }, (_, i) => i).join(" ");

// The expected squares come from another QR program, the one inside npm, set to the mask chosen here:
// a mistake made here would not be made there too.
describe("QR code", () => {
  it("draws the same squares as another program", () => {
    expect(draw("otpauth://totp/x")).toEqual([
      "#######...#.#.#...#######",
      "#.....#.#.####....#.....#",
      "#.###.#...##...#..#.###.#",
      "#.###.#...##.#....#.###.#",
      "#.###.#.#..#.#..#.#.###.#",
      "#.....#...#...##..#.....#",
      "#######.#.#.#.#.#.#######",
      "...........##..#.........",
      "#.#.#.#..##.#..#....#..#.",
      "#.#.##....####..####.#..#",
      "...#..####..#.#..#.#..###",
      "#..#...#..#####.#.#.#..#.",
      "##...####.....#####....##",
      "..#.##..#..#..#...##.#..#",
      "#.#..##.#.#..#..###..####",
      ".#####.#..##...#.#.##...#",
      "#..#######..#...######.#.",
      "........#.####..#...#..##",
      "#######..#.##.###.#.#####",
      "#.....#..#..###.#...#..#.",
      "#.###.#.##.#..#.######..#",
      "#.###.#...##..##....#....",
      "#.###.#.#.#..#.##...#.#.#",
      "#.....#....#....#.##...#.",
      "#######.#...#..###.....##",
    ]);
  });

  it.each([
    [14, 21, "dd5751524df2cef5"],
    [15, 25, "b346f1c3926d2564"],
    [100, 41, "2fac826f3174fa63"],
    [137, 49, "ae70e0f754155fa3"],
    [300, 69, "210c8932943ec8ee"],
    [600, 93, "3d1f27051c468851"],
    [997, 117, "7c761ccfbd3ec640"],
  ])("does so for %i characters on %i squares a side", (length, side, digest) => {
    const rows = draw(NUMBERS.slice(0, length));
    expect(rows).toHaveLength(side);
    expect(createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16)).toBe(digest);
  });

  it("draws nothing when the squares would be too fine for a camera", () => {
    expect(qrCode(NUMBERS.slice(0, 998))).toBeNull();
  });
});
