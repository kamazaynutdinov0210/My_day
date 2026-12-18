# My Day — animation system prompt

Preview: `02-motion-demo.html` (nine triggerable animations in the slate/green
shell). Grounded in UI/UX Pro Max motion presets (SUBTLE tier: 250-350ms,
power1.out, y:8, stagger 0.03, reduced-motion required).

---

Implement the My Day animation system in apps/web. Constraints: (1) OFFLINE
desktop app — NO network deps, NO CDN; bundle any dep locally. (2) Motion is
SUBTLE tier (Minimalism & Swiss) — motion conveys state, never decorates.
(3) Reduced-motion mandatory: globals.css already has the
`@media (prefers-reduced-motion:reduce)` kill block; every animation must degrade
to final state under it (gate rAF loops on matchMedia).

SHARED TOKENS — globals.css (reuse existing fade-in/slide-in/pop-in/toast-in/
drawer-in keyframes):
  --ease: cubic-bezier(.22,1,.36,1);   /* entrances */
  --ease-in: cubic-bezier(.4,0,1,1);   /* exits — faster than entrances */
  --t-fast: 160ms; --t-base: 240ms; --t-slow: 340ms;
Rules: animate transform/opacity only (never width/height/top — except the one
task-row collapse via max-height/grid-rows); exits ~30% faster; GPU-friendly.

ESSENTIAL
1) Sidebar/nav transitions (app-shell.tsx) — active 2px accent bar slides
   between items (transition top/transform var(--t-base) var(--ease)); hover
   bg/color var(--t-fast); mobile drawer reuses drawer-in.
2) Dashboard staggered entrance (Today page) — opacity 0->1 + y8->0,
   var(--t-base) var(--ease), stagger 30ms, cap ~8 items. Target stable
   data-attr/class (not array index). Run once on mount.
3) Card hover (ui/card.tsx) — translateY(-2px) + border->faint + subtle shadow,
   var(--t-fast); press back to 0.
4) Task completion — checkbox check draws via SVG stroke-dashoffset (var(--t-base),
   ~60ms delay); label strike + color->faint; row collapses (max-height/opacity,
   var(--t-slow)) after ~500ms if completed items hide. Reversible.
5) Modal & dropdown (ui/dialog.tsx + menu.tsx) — dialog: backdrop fade + panel
   scale(.96)->1 + y6->0 var(--t-base); close reverses faster. Dropdown:
   transform-origin top, scale(.98)+y-4 -> 0, var(--t-fast). Keep focus-trap.

HIGH
6) Progress rings & counters — SVG stroke-dasharray/offset transition (~800ms);
   number count-up via rAF (gate on reduced-motion -> final number instantly).
7) Calendar transitions & drag-and-drop — view change = crossfade + small slide.
   Drag-drop needs a lib: @dnd-kit/core (+ sortable), bundled locally, accessible,
   keyboard-capable; provide non-drag fallback (WCAG 2.5.7): keyboard move + a
   "move to…" control.
8) Toast/notifications — reuse toast-in; exit faster fade+y via --ease-in; stack
   bottom-right; auto-dismiss ~4s; pause on hover; aria-live=polite.
9) Skeleton loading — shimmer sweep (background-position, ~1.1s); cross-fade to
   real content (var(--t-base)); reserve box size (no CLS).
10) AI typing & streaming — render streamed tokens as they arrive; fade each
    chunk in (var(--t-fast)); blinking caret while streaming; 3-dot pulse before
    first token. Pure CSS caret/dots.

MEDIUM
11) Chart/analytics — animate series in on mount (bars grow from baseline / line
    draws via stroke-dashoffset), 400-600ms, stagger <=8; off under reduced-motion.
    Bundle any chart lib locally.
12) Focus-mode transitions — crossfade shell out / focus timer in (var(--t-slow));
    consider View Transitions API with CSS fallback.

OPTIONAL — recommend SKIP (conflict with subtle/offline direction):
13) Ambient background — at most ONE very slow (20s+) low-opacity gradient
    transform, pausable, OFF under reduced-motion and when backgrounded.
14) Lottie onboarding — AVOID lottie-web (~250KB + JSON in an offline bundle).
    Prefer inline SVG/CSS illustration with the same stagger. If required, bundle
    lottie-web + .json locally, lazy-load on the onboarding route only, gate on
    reduced-motion.

VERIFY (clean env): pnpm lint && pnpm typecheck && pnpm test && pnpm build.
Toggle OS reduce-motion -> all effects degrade. No new network request. 60fps on
dashboard entrance + task completion. @dnd-kit the only new runtime dep.
Commits:
  feat(web): subtle motion system — nav, entrance, hover, task, modal (essential)
  feat(web): rings/counters, toast, skeleton, dnd calendar, AI stream (high)
