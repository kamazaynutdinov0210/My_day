/**
 * Where the light behind the pages goes (components/scene.tsx draws it).
 * On My Day it sits on the day arc, on the focus page inside the ring, everywhere else on the picked menu item.
 * An element asks for it with data-sun: "arc" (My Day), "on", or "dim" (focus is paused).
 */

const PHONE = 768;

/** Sun position in the window, for the light on the panels. */
let sun = { x: -9999, y: -9999, follows: false };

/** First match that is on screen: menus for the other screen size stay in the page, hidden. */
function shown(selector: string): Element | undefined {
  return [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length > 0 && !e.closest("[data-own]"));
}

export function aimSun() {
  const outer = document.querySelector<HTMLElement>(".scene .sun");
  const inner = outer?.firstElementChild;
  if (!outer || !(inner instanceof HTMLElement)) return;
  const inPage = shown("[data-sun]");
  const target = inPage ?? shown('[data-nav] :is([aria-current="page"], [data-on="true"])') ?? shown("[data-bell]");
  if (!target) return;

  const r = target.getBoundingClientRect();
  sun = { x: r.left + r.width / 2, y: r.top + r.height / 2, follows: !!inPage };
  const kind = inPage?.getAttribute("data-sun");
  const size = (kind === "arc" ? 1 : kind ? 1.05 : 0.6) * (window.innerWidth < PHONE ? 0.62 : 1);
  outer.style.transform = `translateX(${sun.x.toFixed(1)}px)`;
  inner.style.transform = `translateY(${(sun.y + (inPage ? window.scrollY : 0)).toFixed(1)}px) scale(${size})`;
  outer.style.opacity = kind === "dim" ? "0.35" : "1";
  followScroll();
}

/** Every panel catches that light on the edge that faces it. */
export function lightPanes() {
  const panes = [...document.querySelectorAll<HTMLElement>(".pane")].map((e) => [e, e.getBoundingClientRect()] as const);
  for (const [e, r] of panes) {
    e.style.setProperty("--lx", `${(sun.x - r.left).toFixed(0)}px`);
    e.style.setProperty("--ly", `${(sun.y - r.top).toFixed(0)}px`);
  }
}

/** The sun stays on what it lies behind; the land moves slower than the page, so it looks further away. */
export function followScroll() {
  const scene = document.querySelector<HTMLElement>(".scene");
  const outer = scene?.querySelector<HTMLElement>(".sun");
  const land = scene?.querySelector<HTMLElement>(".land");
  if (!scene || !outer || !land) return;
  outer.style.translate = sun.follows ? `0 ${-window.scrollY}px` : "";
  land.style.translate = scene.dataset.mode === "home" ? `0 ${(-window.scrollY * 0.35).toFixed(1)}px` : "";
}
