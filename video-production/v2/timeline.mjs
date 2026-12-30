// The edit: what happens when. Everything hangs on the measured times of the spoken sentences.
import { existsSync, readFileSync } from "node:fs";

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
export const times = read("../audio/v2/times.json");
const scene = (id) => times.scenes.find((s) => s.id === id);
/** Start and end of the sentence with this number in a scene. */
const L = (id, i) => times.lines.filter((l) => l.scene === id)[i].start;
const E = (id, i) => times.lines.filter((l) => l.scene === id)[i].end;
export const takes = Object.fromEntries(["open", "focus", "ask", "habits", "more", "look"].filter((id) => existsSync(new URL(`../recordings/v2/${id}/take.json`, import.meta.url))).map((id) => [id, read(`../recordings/v2/${id}/take.json`)]));
const M = (id) => takes[id].marks;
const from = (id) => scene(id).start;
const to = (id) => scene(id).end;

/** The camera never turns. `c` is the point of the app in the middle of the picture, `s` how many times as big.
 *  FULL fills the picture with the whole app. WIDE leaves room for words below. The others hold one whole panel. */
const FULL = { c: [720, 405], s: 4 / 3 };
const WIDE = { c: [720, 490], s: 1.03 };
const NEAR = { c: [656, 395], s: 2.1 }; // the arc with the tasks below it
const ARC = { c: [656, 262], s: 2.3 };
const CLOCK = { c: [668, 402], s: 1.9 };
const COLUMN = { c: [836, 574], s: 2.285 }; // the assistant, at the bottom
const slow = (view, more = 1.02) => ({ ...view, s: view.s * more });

/** For each app scene: `sync` ties seconds of the film to seconds of the take, `cam` holds the views.
 *  `spots` darken everything except one panel, `rings` draw a line around something. */
const clickAt = L("open", 1) + 0.15;
const settled = M("open").click + 4.5;
export const shots = {
  open: {
    take: "open",
    sync: [[0, M("open").click - clickAt], [clickAt, M("open").click]],
    cam: [[0, FULL], [L("open", 0) - 0.5, FULL], [clickAt - 0.2, NEAR], [clickAt + 1.3, slow(NEAR)], [to("open") - 0.25, FULL]],
  },
  reveal: {
    take: "open",
    sync: [[from("reveal"), settled], [to("arc"), settled + to("arc") - from("reveal")]],
    cam: [
      [from("reveal"), WIDE], [from("reveal") + 1.0, WIDE], [to("reveal") - 0.1, slow(WIDE)],
      [from("arc") + 1.9, ARC], [to("arc") - 1.9, slow(ARC, 1.03)], [to("arc") - 0.35, FULL],
    ],
    rings: [
      { at: L("arc", 1) + 0.15, until: E("arc", 1) + 0.1, c: [599, 172], r: 24 },
      { at: L("arc", 1) + 1.6, until: E("arc", 1) + 0.25, c: [657, 166], r: 56, ry: 24 },
      { at: L("arc", 1) + 1.9, until: E("arc", 1) + 0.25, c: [844, 225], r: 34 },
    ],
  },
  focus: {
    take: "focus",
    sync: [
      [from("focus") - 0.3, M("focus").start - 1.9],
      [E("focus", 0) - 0.5, M("focus").start],
      [L("focus", 1) - 0.45, M("focus").jump - 0.05],
      [L("focus", 1) + 0.85, M("focus").hold],
      [L("focus", 1) + 0.85 + 6, M("focus").hold + 6],
    ],
    cam: [
      [from("focus") + 0.35, FULL], [from("focus") + 2.1, CLOCK], [L("focus", 1) + 2.9, slow(CLOCK)],
      [L("focus", 1) + 4.2, { c: [960, 424], s: 2 }], [to("focus") - 1.3, { c: [961, 424], s: 2.02 }], [to("focus") - 0.2, FULL],
    ],
    spots: [
      { at: from("focus") + 1.2, until: L("focus", 1) + 3.3, box: [259, 62, 817, 719], dark: 0.5 },
      { at: L("focus", 1) + 3.5, until: to("focus") - 0.7, box: [1091, 367, 323, 114], dark: 0.82 },
    ],
    rings: [{ at: L("focus", 1) + 3.7, until: to("focus") - 0.7, box: [1091, 367, 323, 114] }],
  },
  ask: {
    take: "ask",
    sync: [
      [from("ask") - 0.3, 0.1],
      [L("ask", 2) - 0.05, M("ask").type],
      [E("ask", 2) + 0.05, M("ask").send],
      [L("ask", 3) + 0.1, M("ask").card],
      [L("ask", 4) + 0.35, M("ask").yes],
      [L("ask", 4) + 2.0, M("ask").calendar],
      // The app shows a half-moved page for a moment while the calendar opens: those pictures are left out.
      [L("ask", 4) + 2.3, M("ask").calendar + 0.3],
      [L("ask", 4) + 2.301, M("ask").calendar + 0.5],
      [L("ask", 4) + 2.301 + 5, M("ask").calendar + 5.5],
    ],
    cam: [
      [from("ask") + 0.35, FULL], [L("ask", 1) + 0.4, COLUMN], [E("ask", 2), COLUMN],
      [L("ask", 3) + 1.3, { ...COLUMN, c: [836, 290] }], [L("ask", 4) + 0.6, { ...slow(COLUMN), c: [836, 290] }],
      [L("ask", 4) + 1.7, FULL], [L("ask", 4) + 2.6, FULL],
      [L("ask", 4) + 3.95, { c: [703, 325], s: 2.07 }], [to("ask") - 1.4, { c: [703, 325], s: 2.1 }], [to("ask") - 0.3, FULL],
    ],
    rings: [{ at: L("ask", 4) + 3.35, until: to("ask") - 1.0, box: [M("ask").eventBox[0] - 14, M("ask").eventBox[1] - 9, 118, 52] }],
  },
  habits: {
    take: "habits",
    sync: [
      [from("habits") - 0.3, 0.2],
      [L("habits", 1) + 0.25, M("habits").one],
      [L("habits", 1) + 1.35, M("habits").two],
      [L("habits", 1) + 1.35 + 3.8, M("habits").two + 3.8],
    ],
    cam: [
      [from("habits") + 0.35, FULL], [L("habits", 1), { c: [840, 345], s: 1.6 }],
      [to("habits") - 1.4, { c: [840, 345], s: 1.62 }], [to("habits") - 0.3, FULL],
    ],
  },
  more: {
    take: "more",
    sync: [
      [from("more") - 0.3, M("more").Projects - 0.6],
      [L("more", 0) - 0.05, M("more").Projects],
      [L("more", 1) - 0.05, M("more").Notes],
      [L("more", 2) - 0.05, M("more").Analytics],
      [L("more", 3) - 0.05, M("more").Reminders],
      [L("more", 3) - 0.05 + 6, M("more").Reminders + 6],
    ],
    cam: [
      [from("more"), FULL], [L("more", 3) + 0.5, FULL], [L("more", 3) + 1.7, { c: [670, 237], s: 2.285 }],
      [L("more", 4) - 0.6, { c: [670, 236], s: 2.3 }], [L("more", 4) + 0.6, FULL], [to("more") + 0.3, slow(FULL, 1.03)],
    ],
  },
  look: {
    take: "look",
    sync: [
      [from("look") - 0.3, M("look").click - 1.4],
      [E("look", 0) - 0.35, M("look").click],
      [E("look", 0) - 0.35 + 3, M("look").click + 3],
    ],
    cam: [[from("look") + 0.3, slow(FULL, 1.03)], [E("look", 0) - 0.1, FULL], [L("look", 1) + 0.6, ARC], [to("look") + 0.3, slow(ARC)]],
  },
};
/** Pictures of the settled home page, used outside the app scenes. */
export const home = { calm: settled, end: M("open").click - clickAt + to("open") };
/** Where the names of the languages are spoken inside one sentence. */
export const languages = [L("look", 1) + 0.75, L("look", 1) + 1.65];

const t = (id, i, plus = 0) => +(L(id, i) + plus).toFixed(3);
/** Words on the picture: short, only where they add something. Gold words stand between stars. */
export const words = [
  { at: t("pieces", 4), until: to("pieces") - 0.1, text: "A day in *pieces*.", y: 925, size: 84 },
  { at: t("reveal", 1), until: to("reveal") - 0.05, text: "*One* page. Your *whole day*.", y: 975, size: 84, later: [2, t("reveal", 2)] },
  { at: t("arc", 0, 1.5), until: L("arc", 1) - 0.1, text: "Morning to *midnight*", y: 950, size: 68 },
  { at: t("arc", 1, 0.2), until: E("arc", 1) + 0.3, text: "*Now*, and what’s next", y: 950, size: 68 },
  { at: t("focus", 1, 3.6), until: to("focus") - 0.7, text: "Time *saved*.", y: 540, size: 110, x: 590 },
  { at: t("ask", 1), until: L("ask", 2) - 0.1, text: "Just *write it*.", y: 500, size: 92 },
  { at: t("ask", 3, 1.0), until: L("ask", 4) - 0.1, text: "You see it *first*.", y: 860, size: 76 },
  { at: t("ask", 4, 3.55), until: to("ask") - 1.0, text: "*Done*.", y: 975, size: 84 },
  { at: t("habits", 1, 0.9), until: to("habits") - 1.0, text: "Keep the *streak*.", y: 930, size: 72 },
  { at: t("more", 4), until: to("more") - 0.1, text: "All in the *same place*.", y: 985, size: 68 },
  { at: t("look", 0), until: L("look", 1) - 0.25, text: "Dark or *light*", y: 985, size: 68 },
  { at: L("look", 1), until: languages[0], text: "*English*", y: 940, size: 72, pill: true },
  { at: languages[0], until: languages[1], text: "*Русский*", y: 940, size: 72, pill: true },
  { at: languages[1], until: to("look") - 0.1, text: "*O‘zbekcha*", y: 940, size: 72, pill: true },
];
export const beats = {
  jump: L("focus", 1) - 0.45,
  pieces: [L("pieces", 0), L("pieces", 1), L("pieces", 2), L("pieces", 3), L("pieces", 4)],
  private: [L("private", 0), L("private", 1), L("private", 2), L("private", 3), E("private", 3)],
  inside: [L("inside", 0), L("inside", 1), L("inside", 2), L("inside", 3), E("inside", 3)],
  proof: [L("proof", 0), L("proof", 1), L("proof", 2), L("proof", 3), E("proof", 1)],
  close: [L("close", 0), L("close", 1), L("close", 2)],
};
/** Film time of a moment in a take. */
const when = (id, at) => {
  const s = shots[id].sync;
  const i = Math.max(1, s.findIndex(([, b]) => b >= at));
  const [[a, x], [b, y]] = [s[i - 1], s[i]];
  return a + ((at - x) / (y - x)) * (b - a);
};
const typed = Array.from({ length: 44 }, (_, i) => ["key", when("ask", M("ask").type + (i * 2.9) / 44)]);
export const effects = [
  ["click", when("open", M("open").click)], ["done", when("open", M("open").click) + 0.08],
  ["whoosh", from("pieces")], ["soft", L("pieces", 1)], ["soft", L("pieces", 2)], ["soft", L("pieces", 3)],
  ["whoosh", from("reveal") + 0.5], ["deep", from("reveal") + 0.75],
  ["whoosh", from("arc") + 0.8], ["whoosh", from("focus")],
  ["click", when("focus", M("focus").start)], ["fill", when("focus", M("focus").hold), 1.5], ["done", when("focus", M("focus").saved) - 0.3],
  ["whoosh", from("ask")], ...typed, ["soft", when("ask", M("ask").card)], ["click", when("ask", M("ask").yes)], ["done", when("ask", M("ask").yes) + 0.08], ["whoosh", when("ask", M("ask").calendar) + 0.1],
  ["whoosh", from("habits")], ["click", when("habits", M("habits").one)], ["done", when("habits", M("habits").one) + 0.08], ["click", when("habits", M("habits").two)], ["done", when("habits", M("habits").two) + 0.08],
  ...["Projects", "Notes", "Analytics", "Reminders"].map((n) => ["click", when("more", M("more")[n])]),
  ["click", when("look", M("look").click)], ["whoosh", languages[0]], ["whoosh", languages[1]],
  ["deep", from("private") + 0.1], ["soft", beats.private[1]], ["soft", beats.private[2]],
  ["whoosh", from("inside")], ["soft", beats.inside[1] + 0.2], ["soft", beats.inside[2]], ["done", beats.inside[2] + 2.4], ["click", beats.inside[4] - 0.7], ["done", beats.inside[4] - 0.6],
  ["deep", from("proof") + 0.1], ["done", beats.proof[1] + 1.5], ["whoosh", beats.proof[2]], ["whoosh", from("close")], ["deep", beats.close[0]],
];
