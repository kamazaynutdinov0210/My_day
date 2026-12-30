import { aimSun, lightPanes } from "./scene";

/**
 * Movement for the whole app. Pages say what things are with data attributes, this file moves them:
 *
 *   data-pick    a light glides to the picked child. Values: "" (row), "pill", "solid", "dock", or "row" when
 *                only data-on marks the pick (rows that hold other toggles)
 *   data-glide   a softer light follows the pointer and keyboard focus over data-row / data-item;
 *                its value widens the light by that many pixels
 *   data-flow    a list: its data-row children travel to their new place, removed ones fade where they stood
 *   data-roll    a number that rolls when it changes (components/roll.tsx)
 *   data-rise    joins the wave a page arrives in, together with .pane and data-row
 *   data-draw, data-tip, data-grow, data-wipe, data-orbit, data-pop
 *                ring line, its bead, bars, habit bands, the sun and the events on the arc: drawn once on arrival
 *
 * Rules: measure everything before anything starts to move, because a moving parent changes what offsets are
 * measured against. A list must be positioned (globals.css does that), so its rows share one reference box.
 * Do not use divide-y or space-y on these containers: the light is an extra child. Nodes made here carry data-own.
 * When the system asks for less motion the lights jump and nothing else moves.
 */

const EASE = "cubic-bezier(.22,1,.36,1)";
const PICKED = '[aria-current="page"],[aria-pressed="true"],[aria-selected="true"],[data-on="true"]';
const RISE = "[data-rise],.pane,[data-row]";
const GLIDE = "[data-glide] :is([data-row],[data-item])";
/** Bigger changes (a list that replaces its placeholder) are not worth a slow slide. */
const TALLEST_SLIDE = 400;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Flow {
  w: number;
  rows: Map<HTMLElement, Box>;
  pane: HTMLElement | null;
  tall: number;
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const isOwn = (n: Element) => n instanceof HTMLElement && n.dataset.own !== undefined;
const px = (n: number) => `${n}px`;

/** Layout position inside `box`, whatever is moving at the moment. */
function at(e: HTMLElement, box: HTMLElement): Box {
  let x = 0;
  let y = 0;
  for (let n: HTMLElement | null = e; n && n !== box; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  return { x, y, w: e.offsetWidth, h: e.offsetHeight };
}

function own<K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  e.dataset.own = "";
  e.setAttribute("aria-hidden", "true");
  return e;
}

/** Fade out a node React has already let go of, at the place where it stood. */
function ghost(node: HTMLElement, parent: HTMLElement, box: Partial<Record<"left" | "top" | "width" | "height" | "overflow", string>>, to: string, ms: number) {
  node.dataset.own = "";
  node.removeAttribute("data-row");
  node.setAttribute("aria-hidden", "true");
  node.inert = true;
  Object.assign(node.style, { position: "absolute", margin: "0", right: "auto", bottom: "auto", pointerEvents: "none", ...box });
  parent.append(node);
  const done = () => node.remove();
  node.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: to }], { duration: ms, easing: EASE, fill: "forwards" }).finished.then(done, done);
}

/** The light stretches a little towards where it is going, then settles. */
const lightAt = new WeakMap<HTMLElement, { box: number[]; run?: Animation }>();
function light(box: HTMLElement, to: HTMLElement | null, className: "thumb" | "hover-light", { pad = 0, jump = false } = {}) {
  let t = box.querySelector<HTMLElement>(`:scope > .${className}`);
  const target = to && to.offsetWidth > 0 ? to : null;
  if (!target) {
    t?.classList.remove("show");
    return;
  }
  const fresh = !t;
  if (!t) {
    t = own("i", className);
    box.append(t);
    if (className === "thumb") box.dataset.lit = "";
  }
  const p = at(target, box);
  const b = [p.x - pad, p.y, p.w + pad * 2, p.h];
  const last = lightAt.get(t);
  const shown = t.classList.contains("show");
  if (shown && last?.box.every((v, i) => Math.abs(v - b[i]!) < 0.5)) return;

  const now = getComputedStyle(t);
  const a = [now.left, now.top, now.width, now.height].map(parseFloat);
  last?.run?.cancel();
  const frame = (v: number[]) => ({ left: px(v[0]!), top: px(v[1]!), width: px(v[2]!), height: px(v[3]!) });
  Object.assign(t.style, frame(b));
  t.classList.add("show");
  if (fresh || !shown || jump || calm()) {
    lightAt.set(t, { box: b });
    return;
  }
  const mid = [0, 0, 0, 0];
  for (const i of [0, 1]) {
    const reach = Math.min(26, Math.abs(b[i]! - a[i]!) * 0.24);
    const along = (from: number, end: number) => from + (end - from) * 0.6;
    const start = along(a[i]!, b[i]!) - reach;
    const end = along(a[i]! + a[i + 2]!, b[i]! + b[i + 2]!) + reach;
    mid[i] = start;
    mid[i + 2] = end - start;
  }
  const run = t.animate(
    [{ ...frame(a), easing: "cubic-bezier(.35,0,.6,1)" }, { ...frame(mid), offset: 0.34, easing: EASE }, frame(b)],
    { duration: 480 },
  );
  lightAt.set(t, { box: b, run });
}

function place(box: HTMLElement, jump = false) {
  const marks = box.dataset.pick === "row" ? '[data-on="true"]' : PICKED;
  const picked = [...box.querySelectorAll<HTMLElement>(marks)].find((e) => e.closest("[data-pick]") === box && !e.closest("[data-own]"));
  light(box, picked ?? null, "thumb", { jump });
}

/** Everything inside `node` arrives as one wave that starts at its top left corner and runs to the far one. */
function wave(node: HTMLElement) {
  const all = <T extends Element>(s: string) => [...(node.matches(s) ? [node as unknown as T] : []), ...node.querySelectorAll<T>(s)];
  const rising = all<HTMLElement>(RISE);
  const root = node.getBoundingClientRect();
  const delay = new Map(
    rising.map((e) => {
      const r = e.getBoundingClientRect();
      return [e as Element, r.width ? (r.left - root.left) * 0.07 + (r.top - root.top) * 0.2 : Infinity];
    }),
  );
  const from = (e: Element) => {
    const d = delay.get(e.closest(".pane,[data-rise]") ?? node) ?? 0;
    return Number.isFinite(d) ? d : 0;
  };
  for (const e of rising) {
    const wait = delay.get(e)!;
    // Beyond this point the page is off screen or the person is already reading.
    if (wait > 260) continue;
    const inner = !!e.parentElement?.closest(".pane");
    e.animate([{ opacity: 0, transform: `translateY(${inner ? 12 : 22}px)` }, { opacity: 1, transform: "none" }], {
      duration: inner ? 480 : 600,
      delay: Math.max(0, wait) + (inner ? 60 : 0),
      easing: EASE,
      fill: "backwards",
    });
  }
  const draw = (selector: string, frames: (e: SVGElement | HTMLElement, i: number) => Keyframe[], duration: number, extra: (i: number) => number = () => 0) =>
    all<SVGElement | HTMLElement>(selector).forEach((e, i) => {
      if (from(e) <= 260) e.animate(frames(e, i), { duration, delay: Math.max(0, from(e)) + extra(i), easing: EASE, fill: "backwards" });
    });
  draw("[data-draw]", (e) => [{ strokeDashoffset: e.getAttribute("stroke-dasharray")?.split(" ")[0] ?? "0" }, { strokeDashoffset: e.getAttribute("stroke-dashoffset") ?? "0" }], 1200, () => 80);
  draw("[data-tip]", (e) => [{ transform: "rotate(0deg)" }, { transform: e.style.transform }], 1200, () => 80);
  draw("[data-orbit]", (e) => [{ transform: `rotate(-${e.dataset.orbit}deg)` }, { transform: "rotate(0deg)" }], 1300);
  draw("[data-pop]", () => [{ opacity: 0 }, { opacity: 1 }], 500, (i) => 320 + Math.min(i, 8) * 110);
  draw('[data-grow="x"]', () => [{ transform: "scaleX(0)" }, { transform: "none" }], 900, () => 120);
  draw('[data-grow="y"]', () => [{ transform: "scaleY(0)" }, { transform: "none" }], 760, (i) => 90 + Math.min(i, 16) * 45);
  draw("[data-wipe]", () => [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], 1200, (i) => Math.min(i, 10) * 70);
}

/** The menu comes in from its edge, once, when the app opens. */
function menuIn(shell: HTMLElement) {
  shell.querySelectorAll<HTMLElement>("[data-nav] [data-item]").forEach((e, i) =>
    e.animate([{ opacity: 0, transform: "translateX(-18px)" }, { opacity: 1, transform: "none" }], { duration: 620, delay: i * 26, easing: EASE, fill: "backwards" }),
  );
}

/** Start moving things inside `root`. Returns a function that stops it. */
export function startMotion(root: HTMLElement): () => void {
  if (typeof MutationObserver !== "function" || typeof ResizeObserver !== "function" || typeof root.animate !== "function") return () => undefined;

  const styles = getComputedStyle(document.documentElement);
  const easing = styles.getPropertyValue("--soft").trim();
  const SOFT = easing && CSS.supports("transition-timing-function", easing) ? easing : EASE;

  const flows = new Map<HTMLElement, Flow>();
  const picks = new Set<HTMLElement>();
  const texts = new WeakMap<Element, string>();
  const trips = new WeakMap<HTMLElement, Animation>();
  const heights = new WeakMap<HTMLElement, Animation>();
  let over: HTMLElement | null = null;
  let scrolled = window.scrollY;

  const read = (flow: HTMLElement): Flow => {
    const rows = new Map<HTMLElement, Box>();
    for (const e of flow.querySelectorAll<HTMLElement>("[data-row]")) {
      if (e.parentElement?.closest("[data-flow]") === flow && !e.closest("[data-own]")) rows.set(e, at(e, flow));
    }
    const pane = flow.closest<HTMLElement>(".pane");
    return { w: flow.offsetWidth, rows, pane, tall: pane?.offsetHeight ?? 0 };
  };

  /** Rows travel from where they were drawn last, also when that was in the middle of an earlier trip. */
  const settle = (changed: HTMLElement[]) => {
    const quiet = calm();
    const moves: [HTMLElement, number, number][] = [];
    const gone: [HTMLElement, HTMLElement, Box][] = [];
    const fresh: HTMLElement[][] = [];
    const tall = new Map<HTMLElement, number>();

    for (const flow of changed) {
      const before = flows.get(flow);
      if (!before?.pane || tall.has(before.pane)) continue;
      const running = heights.get(before.pane);
      tall.set(before.pane, running?.playState === "running" ? before.pane.offsetHeight : before.tall);
      running?.cancel();
    }
    for (const flow of changed) {
      const before = flows.get(flow);
      const now = read(flow);
      flows.set(flow, now);
      if (!before || quiet) continue;
      const added: HTMLElement[] = [];
      for (const [row, b] of now.rows) {
        const was = before.rows.get(row);
        if (!was) {
          added.push(row);
          continue;
        }
        let dx = was.x - b.x;
        let dy = was.y - b.y;
        if (trips.get(row)?.playState === "running") {
          const m = new DOMMatrixReadOnly(getComputedStyle(row).transform);
          dx += m.e;
          dy += m.f;
        }
        if (Math.abs(dx) + Math.abs(dy) > 0.6) moves.push([row, dx, dy]);
      }
      for (const [row, b] of before.rows) if (!row.isConnected && row.dataset.out !== "none") gone.push([row, flow, b]);
      if (added.length) fresh.push(added);
    }
    const slides = [...tall].map(([pane, h]) => [pane, h, pane.offsetHeight] as const).filter(([pane, h, to]) => pane.isConnected && Math.abs(to - h) > 1 && Math.abs(to - h) < TALLEST_SLIDE);

    // Panels that change places also turn another edge to the light.
    if ([...moves.map(([row]) => row), ...fresh.flat()].some((row) => row.matches(".pane"))) lightPanes();

    // Everything is measured. From here on things move.
    for (const [row, dx, dy] of moves) {
      trips.get(row)?.cancel();
      trips.set(row, row.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 620, easing: SOFT }));
    }
    for (const [row, flow, b] of gone) {
      const place = { left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h) };
      ghost(row, flow, place, "translateX(26px)", 260);
    }
    for (const rows of fresh) {
      rows.slice(0, 24).forEach((row, i) =>
        row.animate([{ opacity: 0, transform: rows.length > 2 ? "translateY(12px)" : "translateY(-8px) scale(.97)" }, { opacity: 1, transform: "none" }], {
          duration: 480,
          delay: 70 + (rows.length > 2 ? i * 22 : 0),
          easing: EASE,
          fill: "backwards",
        }),
      );
    }
    if (!quiet) for (const [pane, h, to] of slides) heights.set(pane, pane.animate([{ height: px(h) }, { height: px(to) }], { duration: 480, easing: EASE }));
  };

  const sizes = new ResizeObserver((entries) => {
    const settled: HTMLElement[] = [];
    let menu = false;
    for (const { target } of entries) {
      const e = target as HTMLElement;
      if (!e.isConnected) {
        sizes.unobserve(e);
        flows.delete(e);
        picks.delete(e);
        continue;
      }
      if (picks.has(e)) {
        place(e, true);
        menu ||= e.dataset.nav !== undefined;
      }
      const flow = flows.get(e);
      if (!flow) continue;
      if (Math.abs(flow.w - e.offsetWidth) > 0.5) flows.set(e, read(e));
      else settled.push(e);
    }
    if (settled.length) settle(settled);
    if (menu) aimSun();
  });

  /** Take note of the lists, pickers and numbers inside a node that has just appeared. */
  const learn = (node: HTMLElement) => {
    const each = (selector: string, f: (e: HTMLElement) => void) => {
      if (node.matches(selector)) f(node);
      node.querySelectorAll<HTMLElement>(selector).forEach(f);
    };
    each("[data-flow]", (e) => {
      if (flows.has(e)) return;
      flows.set(e, read(e));
      sizes.observe(e);
    });
    each("[data-pick]", (e) => {
      if (picks.has(e)) return;
      picks.add(e);
      place(e);
      sizes.observe(e);
    });
    each("[data-roll]", (e) => texts.set(e, e.textContent ?? ""));
  };

  const roll = (e: HTMLElement, old: string) => {
    const inner = e.firstElementChild;
    if (!(inner instanceof HTMLElement) || calm()) return;
    const last = own("span");
    last.textContent = old;
    ghost(last, e, { left: "0", top: "0" }, "translateY(-70%)", 260);
    inner.animate([{ opacity: 0, transform: "translateY(70%)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: SOFT });
  };

  const glide = (row: HTMLElement | null) => {
    const box = row?.closest<HTMLElement>("[data-glide]") ?? null;
    if (over && over !== box && over.isConnected) light(over, null, "hover-light");
    over = box;
    if (box && row) light(box, row, "hover-light", { pad: Number(box.dataset.glide) || 0 });
  };

  const changes = new MutationObserver((records) => {
    const slot = document.getElementById("main-content");
    const touched = new Set<HTMLElement>();
    const added = new Set<HTMLElement>();
    const rolled = new Set<HTMLElement>();
    const oldPages: HTMLElement[] = [];
    let repick = false;
    let sun = false;

    for (const r of records) {
      const host = r.target instanceof Element ? r.target : r.target.parentElement;
      if (!host || host.closest("[data-own]")) continue;
      const number = host.closest<HTMLElement>("[data-roll]");
      if (number) {
        rolled.add(number);
        continue;
      }
      if (r.type === "attributes") {
        if (r.attributeName === "data-sun") sun = true;
        else repick = true;
        continue;
      }
      if (r.type !== "childList") continue;
      let real = false;
      for (const n of r.addedNodes) {
        if (!(n instanceof Element) || isOwn(n)) continue;
        real = true;
        if (n instanceof HTMLElement && n.isConnected) added.add(n);
      }
      for (const n of r.removedNodes) {
        if (!(n instanceof Element) || isOwn(n)) continue;
        real = true;
        if (host === slot && n instanceof HTMLElement && !n.isConnected) oldPages.push(n);
      }
      if (!real) continue;
      repick = true;
      for (let f = host.closest<HTMLElement>("[data-flow]"); f; f = f.parentElement?.closest<HTMLElement>("[data-flow]") ?? null) touched.add(f);
    }

    const known = [...touched].filter((f) => flows.has(f));
    const arrivals = [...added].filter((n) => !known.some((f) => flows.get(f)!.rows.has(n)));
    const turn = arrivals.some((n) => n.parentElement === slot || (slot && n.contains(slot)));
    settle(known);

    for (const n of arrivals) learn(n);
    if (repick) for (const box of picks) if (box.isConnected) place(box);
    if (turn || sun || arrivals.some((n) => n.matches("[data-sun]") || n.querySelector("[data-sun]"))) aimSun();
    if (turn || arrivals.some((n) => n.matches(".pane") || n.querySelector(".pane"))) lightPanes();

    if (!calm()) {
      // The page that leaves is drawn where the person last saw it, although the window has scrolled up by now.
      if (slot && turn) {
        for (const page of oldPages) {
          page.querySelectorAll("dialog").forEach((d) => d.remove());
          ghost(page, slot, { left: "0", top: px(window.scrollY - scrolled), width: "100%", height: px(window.innerHeight + scrolled), overflow: "hidden" }, "none", 130);
        }
      }
      for (const n of arrivals) {
        const inPage = slot?.contains(n) || (slot && n.contains(slot));
        if (!inPage || n.closest("dialog") || n.parentElement?.closest("[data-flow]")) continue;
        const shell = n.contains(slot);
        wave(shell ? slot! : n);
        if (shell) menuIn(n);
      }
    }
    for (const e of rolled) {
      const text = e.firstElementChild?.textContent ?? "";
      const old = texts.get(e);
      texts.set(e, text);
      if (old !== undefined && old !== text) roll(e, old);
    }
    if (over && touched.size) {
      const hovered = [...document.querySelectorAll<HTMLElement>(":hover")].reverse().find((e) => e.matches(GLIDE));
      glide(hovered ?? null);
    }
    scrolled = window.scrollY;
  });

  const onOver = (e: PointerEvent) => {
    if (e.pointerType === "touch" || document.documentElement.dataset.dragging !== undefined) return;
    glide(e.target instanceof Element ? e.target.closest<HTMLElement>(GLIDE) : null);
  };
  const onLeave = () => glide(null);
  const onFocus = (e: FocusEvent) => {
    if (e.target instanceof Element && e.target.matches(":focus-visible")) glide(e.target.closest<HTMLElement>(GLIDE));
  };
  const onScroll = () => {
    scrolled = window.scrollY;
  };

  learn(root);
  aimSun();
  lightPanes();
  const first = document.getElementById("main-content");
  if (first && !calm()) wave(first);

  changes.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["aria-current", "aria-pressed", "aria-selected", "data-on", "data-sun"],
  });
  document.addEventListener("pointerover", onOver);
  document.documentElement.addEventListener("pointerleave", onLeave);
  document.addEventListener("focusin", onFocus);
  window.addEventListener("scroll", onScroll, { passive: true });
  // The web font changes widths after the first placement.
  void document.fonts?.ready.then(() => picks.forEach((box) => box.isConnected && place(box, true)));

  return () => {
    changes.disconnect();
    sizes.disconnect();
    document.removeEventListener("pointerover", onOver);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("focusin", onFocus);
    window.removeEventListener("scroll", onScroll);
  };
}
