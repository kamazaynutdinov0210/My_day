# My Day — UI restyle prompt (rustyfiles / Zed look)

Preview: `01-mockup-rustyfiles-restyle.html` (Slate default, Amber toggle in top bar).
Palette validated with the UI/UX Pro Max skill: pattern = App Shell, style =
Minimalism & Swiss, type = Inter, motion dial 3 (subtle). Dark palette = the
skill's "Developer Tool / IDE" (slate + one green accent).

---

Restyle the My Day web UI (apps/web) to the "rustyfiles / Zed (GPUI)" aesthetic:
near-black flat surfaces, 1px hairline borders, dense rows, small radii, a green
accent (Slate) with a warm-amber brand alternate (toggle), and monospace
metadata. This is a token + primitive re-skin, NOT a rebuild. NOTE: My Day ships
as an OFFLINE Windows desktop app (Electron loads this same web UI), so introduce
NO new network dependencies (fonts, CDNs, etc.).

PRINCIPLES
- Flat, not glassy: neutralize the `.glass` utility to a solid `surface` and
  remove soft drop shadows. Panels = `bg-surface` + `1px solid line`.
- Hairlines everywhere: separate rows/panels with 1px line/line-soft borders.
- Dense: nav items ~27px, list rows ~32-34px, card headers ~33px. Radii ~5px.
- Monospace metadata: numbers, times, counts, badges use a mono stack + tabular-nums.
- Keep: ⌘K palette, light/dark themes, WCAG-AA contrast, `*:focus-visible` ring
  (recolor to accent), prefers-reduced-motion block. Don't regress accessibility.

1) DESIGN TOKENS — apps/web/src/app/globals.css ("R G B" channels). Mirror in
   design-system/my-day/MASTER.md.
   DARK ([data-theme="dark"], :root):
     --bg: 15 23 42;  --surface: 27 35 54;  --raised: 39 47 66;
     --line: 51 65 85;  --line-soft: 35 44 68;
     --fg: 248 250 252;  --muted: 148 163 184;  --faint: 91 102 120;
     --accent: 34 197 94;  --accent-fg: 15 23 42;       /* run green */
     --good: 34 197 94;  --warn: 224 178 74;  --bad: 239 68 68;
     Flatten shadow vars (near-zero).
   LIGHT ([data-theme="light"]):
     --bg: 248 250 252;  --surface: 255 255 255;  --raised: 241 245 249;
     --line: 226 232 240;  --line-soft: 238 242 247;
     --fg: 15 23 42;  --muted: 100 116 139;  --faint: 148 163 184;
     --accent: 22 163 74;  --accent-fg: 255 255 255;
     --good: 22 163 74;  --warn: 161 98 7;  --bad: 220 38 38;
   AMBER alternate (toggle):
     [data-accent="amber"] { --accent: 214 171 96; --accent-fg: 24 16 4; }
     [data-accent="amber"][data-theme="light"] { --accent: 146 96 20; --accent-fg: 255 255 255; }
   Add --radius: 5px. Add --line-soft and --faint tokens.

2) TAILWIND — apps/web/tailwind.config.ts
   - Add colors: lineSoft, faint.
   - fontFamily.mono = SYSTEM stack (no bundled/Google font):
       ["ui-monospace","SFMono-Regular","Menlo","Consolas","monospace"]
   - borderRadius.base = "var(--radius)".

3) SHARED PRIMITIVES — packages/ui/src (restyle once)
   - card.tsx: bg-surface + border border-line + rounded-base; drop shadow-card.
   - button.tsx: rounded-base; secondary = border border-line bg-surface hover:bg-raised;
     primary = bg-accent text-accent-fg.
   - badge.tsx: mono, 10px, border border-line, rounded-[3px].
   - input.tsx: bg-bg + border border-line; focus ring accent.
   - dialog.tsx / menu.tsx / tooltip.tsx: flat panels, 1px borders, no blur.
   - feedback.tsx: line-based, flat.
   - Add a `tabular-nums font-mono` helper for metadata.

4) APP SHELL — apps/web/src/components/app-shell.tsx
   - Sidebar: items ~h-7, gap-0.5, 12.5px; active = bg-raised + 2px left accent bar;
     drop shadow-card on active. Group labels 9.5px faint uppercase; counts mono faint.
   - Logo mark is ALREADY bg-accent text-accent-fg — just remove its shadow-card.
   - OPTIONAL (separate PR): Zed-style tab strip at top of main content, 36px,
     border-b line, active tab underlined in accent.

5) ACCENT TOGGLE — ship BOTH; default Slate (unset), Amber via
   document.documentElement.dataset.accent="amber". Persist in localStorage
   (offline app). Toggle lives in Settings / top bar.

VERIFY (clean env, like CI): pnpm lint && pnpm typecheck && pnpm test && pnpm build.
Both themes x both accents AA. Reduced-motion disables animation; focus rings
visible. Confirm NO new network font/CDN request.
Commit: `style(web): rustyfiles/Zed re-skin — flat hairline tokens, density, mono metadata, slate/amber accent`
