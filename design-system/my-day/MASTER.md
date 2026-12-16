# Design System Master File — My Day

> **LOGIC:** When building a specific page, first check `design-system/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** My Day
**Aesthetic:** RustyFiles / Zed (GPUI) — near-black flat surfaces, 1 px hairlines, dense rows, ~5 px radii, monospace metadata, cool + warm amber accent
**Design Dials:** Variance 3/10 (Calm / Tool-like) | Motion 3/10 (Subtle) | Density 8/10 (Dense)

---

## Global Rules

### Aesthetic Principles

1. **Flat, not glassy.** Solid `surface` / `raised` backgrounds. No `.glass` utility, no backdrop blur panels, no soft drop shadows.
2. **Hairlines everywhere.** Panels, rows, headers, and dividers use 1 px `border-line` (`--line`) borders. Elevation is expressed as a 1 px ring, not a blur.
3. **Dense by default.** Navigation items ~27 px, list rows 32–34 px, card headers ~33 px. Tight padding (`p-4`), compact gaps (`gap-1`–`gap-3`).
4. **Small radii.** Base radius `--radius: 5px` (Tailwind `rounded-md`, 6 px, is the practical ceiling). Never `rounded-xl` / `rounded-lg` for surfaces.
5. **Monospace metadata.** Numbers, times, counts, streaks, percentages, badges, and KPIs use the system monospace stack with `tabular-nums` (`font-mono tabular-nums`, utility `.num`). Prose, labels, and headings stay system sans.
6. **Two accents, one switch.** Cool blue (default) and warm amber are user-switchable via `[data-accent="amber"]` on `<html>`, persisted in `localStorage` (`my-day:accent`). Nothing else changes.
7. **Fully offline.** System font stacks only, zero downloaded fonts, zero external CDN/network requests. The Electron desktop client loads this same UI.

### Color Palette

Tokens are CSS custom properties with `R G B` channels so Tailwind can apply opacity modifiers (`rgb(var(--token) / <alpha-value>)`).

#### Dark theme (default) — `:root, [data-theme="dark"]`

| Role | CSS Variable | Channels (R G B) | Hex |
|------|--------------|------------------|-----|
| Background | `--bg` | `11 11 13` | `#0B0B0D` |
| Surface | `--surface` | `17 17 20` | `#111114` |
| Raised | `--raised` | `23 23 26` | `#17171A` |
| Line (hairline) | `--line` | `34 47 68` | `#222F44` |
| Foreground | `--fg` | `226 234 247` | `#E2EAF7` |
| Muted foreground | `--muted` | `131 151 182` | `#8397B6` |
| Accent (cool, default) | `--accent` | `96 165 250` | `#60A5FA` |
| Accent foreground | `--accent-fg` | `255 255 255` | `#FFFFFF` |
| Accent (amber override) | `--accent` | `214 171 96` | `#D6AB60` |
| Accent foreground (amber) | `--accent-fg` | `24 16 4` | `#181004` |
| Good | `--good` | `92 200 145` | `#5CC891` |
| Bad | `--bad` | `237 107 101` | `#ED6B65` |
| Warn | `--warn` | `242 184 78` | `#F2B84E` |

#### Light theme — `[data-theme="light"]`

| Role | CSS Variable | Channels (R G B) | Hex |
|------|--------------|------------------|-----|
| Background | `--bg` | `244 247 251` | `#F4F7FB` |
| Surface | `--surface` | `255 255 255` | `#FFFFFF` |
| Raised | `--raised` | `232 239 248` | `#E8EFF8` |
| Line (hairline) | `--line` | `209 219 234` | `#D1DBEA` |
| Foreground | `--fg` | `13 23 42` | `#0D172A` |
| Muted foreground | `--muted` | `76 93 122` | `#4C5D7A` |
| Accent (cool, default) | `--accent` | `37 99 235` | `#2563EB` |
| Accent foreground | `--accent-fg` | `255 255 255` | `#FFFFFF` |
| Accent (amber override) | `--accent` | `146 96 20` | `#926014` |
| Accent foreground (amber) | `--accent-fg` | `255 255 255` | `#FFFFFF` |
| Good | `--good` | `22 122 82` | `#167A52` |
| Bad | `--bad` | `190 45 41` | `#BE2D29` |
| Warn | `--warn` | `168 108 14` | `#A86C0E` |

#### Accent switching

```css
/* Default (cool) lives in :root / [data-theme="dark"] / [data-theme="light"] */
[data-accent="amber"] {
  --accent: 214 171 96;
  --accent-fg: 24 16 4;
}
[data-accent="amber"][data-theme="light"] {
  --accent: 146 96 20;
  --accent-fg: 255 255 255;
}
```

- Default cool state: attribute unset (or empty) — no override.
- Amber state: `document.documentElement.dataset.accent = "amber"`.
- Persistence: `localStorage["my-day:accent"]` (`"cool"` | `"amber"`).
- Controls: Settings → Profile → Accent select, and the top-bar palette toggle button.

### Typography

- **Heading / Body / UI Font:** Inter, locally bundled as woff2 via `next/font/local` (`--font-sans`, weights 400 & 600), with system fallbacks `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`.
- **Metadata / Code Font:** System monospace stack — `"SFMono-Regular", Menlo, Consolas, monospace` (`fontFamily.mono` in `tailwind.config.ts`).
- **No external fonts.** No Google Fonts import, no CDN fetches — the Inter woff2 files ship locally so the Electron desktop build stays fully offline.
- **Metadata class:** `.num` / `font-mono tabular-nums` — apply to numbers, times, counts, streaks, percentages, badges, KPIs.
- **Prose class:** inherited sans — headings, labels, body copy.

### Spacing Variables

*Density: 8/10 — Dense*

| Token | Value | Usage |
|-------|-------|-------|
| `--space-xs` | `4px` / `0.25rem` | Tight gaps, icon gaps |
| `--space-sm` | `8px` / `0.5rem` | Row gaps, inline spacing |
| `--space-md` | `12–16px` | Standard panel/card padding (`p-3`–`p-4`) |
| `--space-lg` | `20–24px` | Section padding |
| `--space-xl` | `32px` / `2rem` | Page section gaps |

**Density targets:** nav item ≈ 27 px; list row 32–34 px; card header ≈ 33 px.

### Radii

| Token | Value | Usage |
|-------|-------|-------|
| `--radius` | `5px` | Base radius for surfaces and controls |
| `rounded-md` | `6px` | Cards, panels, dialogs, inputs, buttons, menu items |
| `rounded-full` | `9999px` | Status dots, progress bars, avatars, small pills |

Never use `rounded-xl` (12 px) or `rounded-lg` (8 px) on panels/cards.

### Shadow Depths (Flattened)

Elevation is a 1 px hairline ring, not a blur:

| Token | Value | Usage |
|-------|-------|-------|
| `--shadow-card` | `0 0 0 1px rgb(255 255 255 / 0.02)` | Card hairline reinforcement |
| `--shadow-pop` | `0 0 0 1px rgb(255 255 255 / 0.03)` | Popovers / menus |
| `--shadow-dialog` | `0 0 0 1px rgb(255 255 255 / 0.04)` | Dialogs / drawers |

Light theme equivalents use `rgb(15 23 42 / 0.06–0.10)`. No `shadow-xl`, no blurred drop shadows.

---

## Component Specs

### Buttons

```css
/* Primary Button */
.btn-primary {
  background: rgb(var(--accent));
  color: rgb(var(--accent-fg));
  height: 40px;
  padding: 0 16px;
  border-radius: 6px;
  font-family: var(--font-sans);
  font-weight: 500;
  transition: background-color 150ms ease;
  cursor: pointer;
}

.btn-primary:hover { opacity: 0.9; }

/* Outline / Secondary Button */
.btn-outline {
  background: transparent;
  color: rgb(var(--fg));
  border: 1px solid rgb(var(--line));
  height: 40px;
  padding: 0 16px;
  border-radius: 6px;
  transition: background-color 150ms ease;
  cursor: pointer;
}

.btn-outline:hover { background: rgb(var(--raised)); }
```

Sizes: sm `h-8 px-3 text-xs`, md `h-10 px-4`, lg `h-11 px-5`, icon `h-9 w-9`.
Focus: `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`.

### Cards

```css
.card {
  background: rgb(var(--surface));
  border: 1px solid rgb(var(--line));
  border-radius: 6px;
  padding: 16px;
  box-shadow: var(--shadow-card); /* 1px hairline, not a blur */
}
```

No hover lift/transform. Card headers: `flex flex-col gap-1 p-4 pb-2.5` (~33 px tall).

### Inputs

```css
.input {
  height: 40px;
  width: 100%;
  background: rgb(var(--bg));
  color: rgb(var(--fg));
  border: 1px solid rgb(var(--line));
  border-radius: 6px;
  padding: 0 12px;
  font-size: 14px;
  transition: border-color 150ms ease;
}

.input:focus-visible {
  outline: 2px solid rgb(var(--accent));
  outline-offset: 2px;
}

.input[aria-invalid="true"] { border-color: rgb(var(--bad)); }
```

### Modals / Dialogs

```css
.modal {
  background: rgb(var(--surface));
  border: 1px solid rgb(var(--line));
  border-radius: 6px;
  padding: 16px;
  box-shadow: var(--shadow-dialog); /* 1px hairline */
}

.modal-overlay {
  background: rgb(0 0 0 / 0.62); /* no blur */
}
```

### Tab strip (Zed-style)

```css
.tab-strip {
  position: sticky;
  top: 48px; /* below the h-12 top bar */
  height: 32px;
  display: flex;
  align-items: stretch;
  background: rgb(var(--surface));
  border-bottom: 1px solid rgb(var(--line));
  overflow-x: auto;
  scrollbar-width: none;
}

.tab {
  display: flex;
  align-items: center;
  border-right: 1px solid rgb(var(--line));
  font-family: var(--font-sans);
  font-size: 12px;
  color: rgb(var(--muted));
}

.tab:hover { background: rgb(var(--raised)); color: rgb(var(--fg)); }

.tab[aria-current="page"] {
  background: rgb(var(--bg));
  color: rgb(var(--fg));
  box-shadow: inset 0 2px 0 0 rgb(var(--accent)); /* accent top marker */
}
```

- Shows visited routes (from the shared `NAV` registry) as dense tabs; Home (`/`) is pinned and not closable.
- Closing the active tab navigates to its neighbor (or Home); closing others just removes them.
- Open tab set persists in `localStorage` (`my-day:tabs`) so the offline desktop client reopens the same working set.
- Close buttons reveal on hover/focus and are always visible on the active tab; each has an i18n `aria-label`.

### Badges

```css
.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 9999px;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
```

Tones: accent / good / bad / warn / muted / outline — color is never the only signal.

---

## Style Guidelines

**Style:** RustyFiles / Zed (GPUI) — flat, dense, hairline-driven productivity tool

**Keywords:** Near-black, flat, 1px hairline, dense, compact, monospace metadata, tiny radii, high contrast, tool-like, no glass, no blur

**Best For:** Personal productivity apps, desktop-class tool UIs, offline local-first applications

**Key Effects:** 150 ms color transitions, subtle 180–250 ms fade/pop entrance animations, 2 px accent focus ring, `prefers-reduced-motion` respected

### Page Pattern

**Pattern Name:** Tool-first workspace

- **Layout:** Fixed dense sidebar (`w-64`, collapsible to icon rail), sticky 48 px top bar with breadcrumbs, ⌘K palette trigger, theme toggle, accent toggle, notifications, account menu; sticky 32 px Zed-style tab strip for opened routes below it.
- **Content:** Max-width content column with `gap-5`/`gap-6`, dense cards and lists separated by 1 px hairlines.
- **Navigation:** Grouped sidebar (Workspace / Insights), active item uses `bg-raised` + `font-medium`, icons tinted `text-accent` when active.

---

## Motion

**Style tier:** Subtle (3/10)

- Entrance animations: `fade-in` (250 ms), `pop-in` (180 ms), `drawer-in` (220 ms), `toast-in` (200 ms).
- No scroll-jacking, no parallax, no hover lifts/scales.
- `@media (prefers-reduced-motion: reduce)` collapses all animation/transition durations to `0.01 ms`.
- Tailwind `motion-reduce:animate-none` on skeletons, `motion-reduce:transition-none` on animated transitions.

---

## Accessibility

- **WCAG AA contrast per theme** (verified in both dark and light palettes, for both cool and amber accents).
- **Focus rings:** global `*:focus-visible { outline: 2px solid rgb(var(--accent)); outline-offset: 2px; }`; component-level `focus-visible:outline-accent`.
- **Scroll padding:** `html { scroll-padding-top: 5.5rem; }` so focus is not obscured by the sticky top bar.
- **Semantic HTML:** native `<dialog>` modals, `role="menu"` / `menuitem`, `role="progressbar"`, `aria-current="page"`, `aria-pressed`.
- **Reduced motion:** respected globally.
- **Status:** text labels paired with color (badges carry text; color never the only signal).

---

## Anti-Patterns (Do NOT Use)

- ❌ Glassmorphism / `.glass` / backdrop-blur panels
- ❌ Soft drop shadows (`shadow-xl`, blurred elevation)
- ❌ Large radii (`rounded-xl`, `rounded-lg`) on surfaces
- ❌ External font CDNs or any new network dependency
- ❌ Emojis as icons — use SVG (Lucide)
- ❌ Missing `cursor-pointer` on clickable elements
- ❌ Layout-shifting hover transforms
- ❌ Low contrast text — maintain 4.5:1 minimum
- ❌ Invisible focus states
- ❌ Ignoring `prefers-reduced-motion`

---

## Pre-Delivery Checklist

- [ ] Flat surfaces: `bg-surface` + `1px border-line`, no glass/blur/drop-shadow
- [ ] Hairline borders on rows, cards, panels, headers
- [ ] Dense spacing: nav ≈ 27 px, rows 32–34 px, card header ≈ 33 px
- [ ] Radii ≤ 6 px on surfaces/controls
- [ ] Numbers/times/counts/streaks/badges/KPIs use `font-mono tabular-nums`
- [ ] Cool (default) + amber accent both verified; toggle persists in `localStorage`
- [ ] Zero new network requests / external fonts (offline Electron safe)
- [ ] WCAG AA contrast in dark + light, cool + amber
- [ ] Visible accent-colored `:focus-visible` rings
- [ ] `prefers-reduced-motion` respected
- [ ] ⌘K palette, theme switching, i18n, and all existing flows intact
- [ ] No emojis used as icons (Lucide SVG only)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Responsive at 375 / 768 / 1024 / 1440 px; no horizontal scroll on mobile