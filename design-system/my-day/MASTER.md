# Design System Master File — My Day

> **LOGIC:** When building a specific page, first check `design-system/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** My Day
**Aesthetic:** RustyFiles / Zed (GPUI) — flat hairline tool surfaces, dense rows, monospace metadata, 5 themes × 6 accent tokens (WCAG-AA corrected)
**Design Dials:** Variance 3/10 (Calm / Tool-like) | Motion 3/10 (Subtle) | Density 8/10 (Dense)

---

## Global Rules

### Aesthetic Principles

1. **Flat, not glassy.** Solid token surfaces (`bg-card` / `bg-elevated` / `bg-sidebar`). No `.glass` utility, no backdrop blur panels.
2. **Hairlines everywhere.** Panels, rows, headers, and dividers use 1 px `border-line` (`--line`) borders. Elevation is intentionally subtle; see Shadow Depths.
3. **Dense by default.** Navigation items 32 px (40 px in the phone drawer), list rows 32–34 px, card headers ~33 px. Tight padding, compact gaps (`gap-1`–`gap-3`).
4. **Radius scale.** Cards `12px` (`--radius-card`), buttons `9–10px` (`--radius-control`), inputs `9px`, status pills `9999px`.
5. **Monospace metadata.** Numbers, times, counts, streaks, percentages, badges, and KPIs use the system monospace stack with `tabular-nums` (`font-mono tabular-nums`, utility `.num`). Prose, labels, and headings stay sans.
6. **5 themes × 6 accents.** Theme and accent are independent, stored in `localStorage` (`my-day:theme`, `my-day:accent`) and applied to `<html>` via `data-theme` / `data-accent` before first paint by an inline `<head>` script. Accent selectable values: Sage, Lavender, Ocean, Terracotta, Amber, Rose (plus unset = theme default).
7. **Fully offline.** System / locally-bundled fonts only, zero downloaded fonts, zero external CDN/network requests. The Electron desktop client loads this same UI.

### Color Tokens (WCAG-AA corrected)

Cream and Midnight: source of truth is `apps/web/src/app/globals.css`. Other themes and accents: `MyDay-redesign/03-theme-system.html` (`THEMES` / `ACCENTS` maps). `--line` is for hairlines; `--control` is for borders of inputs, buttons and chips (at least 3:1 in Cream and Midnight). In Midnight, yellow is the accent only and always carries dark `--btn-fg` text. In Cream, `--accent` (honey) is never a text colour; use `--accent-strong`. In `apps/web/src/app/globals.css` all tokens are stored as `R G B` channel triplets so Tailwind can apply opacity modifiers (`rgb(var(--token) / <alpha-value>)`). Alias tokens preserve existing component names:

- `--surface` → `var(--card)`
- `--raised` → `var(--elevated)`
- `--accent-fg` → `var(--btn-fg)`
- `--good` → `var(--success)`, `--bad` → `var(--danger)`, `--warn` → `var(--warning)`

#### Themes

| Token | Midnight (default dark) | Graphite (dark) | Cream (default light) | Mist (light) | Porcelain (light) |
|-------|-------------------------|-----------------|---------------|--------------|-------------------|
| `--bg` | `#0D0C0A` | `#17191D` | `#F8F1E2` | `#E9EFF0` | `#F5F6F7` |
| `--sidebar` | `#13120F` | `#1E2126` | `#F1E8D4` | `#DEE7E8` | `#EBEDF0` |
| `--card` (`--surface`) | `#191814` | `#22252A` | `#FFFCF4` | `#FFFFFF` | `#FFFFFF` |
| `--card-2` | `#1F1D18` | `#292D33` | `#FBF6EA` | `#F3F7F6` | `#F9FAFB` |
| `--elevated` (`--raised`) | `#25231D` | `#30343B` | `#FFFDF7` | `#FAFCFB` | `#FFFFFF` |
| `--input` | `#12110E` | `#1C1F24` | `#FCF7EC` | `#E4EBEC` | `#F0F1F3` |
| `--hover` | `#27241D` | `#2B3037` | `#EEE2C9` | `#DDE7E8` | `#E9EBEE` |
| `--active` | `#382F15` | `#353B44` | `#F6DC9E` | `#D1DFE0` | `#DFE2E6` |
| `--fg` | `#F5F1E6` | `#F0F0EE` | `#33291D` | `#26373A` | `#30343A` |
| `--fg-2` | `#BEB8A8` | `#A0A1A3` | `#64543E` | `#66797C` | `#6A727C` |
| `--muted` | `#AAA494` | `#888E97` | `#60513C` | `#5F7072` | `#6E7580` |
| `--line` | `#363229` | `#3A3F47` | `#E0D3BA` | `#D0DCDE` | `#DDE0E4` |
| `--control` | `#847D6B` | = `--line` | `#8B795D` | = `--line` | = `--line` |
| `--selection` | `#544514` | `#303B49` | `#F6DEA0` | `#D7E6E4` | `#E0E8F0` |
| `--accent` | `#F5C842` | `#8D9BAA` | `#AD7210` | `#668A8C` | `#667F9E` |
| `--accent-strong` | `#F5C842` | `#8D9BAA` | `#744908` | `#4C6D6F` | `#4F6A8A` |
| `--btn` | `#F5C842` | `#8D9BAA` | `#4A341F` | `#4C6D6F` | `#4F6A8A` |
| `--btn-fg` (`--accent-fg`) | `#1A1504` | `#17191D` | `#FFF8E8` | `#FFFFFF` | `#FFFFFF` |
| `--success` (`--good`) | `#8BC28A` | `#86B88C` | `#385C38` | `#52816D` | `#438366` |
| `--warning` (`--warn`) | `#F4A460` | `#E3B568` | `#88410A` | `#A77C39` | `#A87932` |
| `--danger` (`--bad`) | `#F28E84` | `#E18A83` | `#982E28` | `#B65F62` | `#B94E55` |
| `--info` | `#8FB6D9` | `#89ACCF` | `#2E5676` | `#56889B` | `#527FA9` |
| `--priority` | `#E2A086` | `#DFA477` | `#804022` | `#B47753` | `#B8754A` |

#### Selectable accents (`[data-accent="…"]` on `<html>`)

Each accent overrides the theme's `--accent`, `--accent-strong`, and `--btn`; `--btn-fg` becomes `#1A1A1A` (AA-verified on all six; white fails AA on all of them). Unset `data-accent` uses the theme default.

| Accent | Hex | Channels | `--btn-fg` |
|--------|-----|----------|------------|
| Sage | `#89977C` | `137 151 124` | `26 26 26` |
| Lavender | `#A99AB8` | `169 154 184` | `26 26 26` |
| Ocean | `#6685A0` | `102 133 160` | `26 26 26` |
| Terracotta | `#B98268` | `185 130 104` | `26 26 26` |
| Amber | `#C3A46F` | `195 164 111` | `26 26 26` |
| Rose | `#C39B91` | `195 155 145` | `26 26 26` |

#### Persistence & defaults

- Keys: `localStorage["my-day:theme"]` (`cream | midnight | mist | porcelain | graphite`), `localStorage["my-day:accent"]` (one of the six, or absent = theme default).
- First run: `prefers-color-scheme: dark` → `midnight` (near-black with yellow), otherwise `cream`; accent unset. The topbar toggle switches between the same two. A saved choice always wins.
- An inline, dependency-free `<head>` script in `app/layout.tsx` applies both attributes before first paint (no flash). `Providers` hydrates the Zustand store in `stores/ui.ts` after mount.
- Settings → Appearance has a 5-theme picker and a 6-accent picker (plus Default), independent of each other and of profile save. Topbar theme toggle jumps between dark/light families and the palette button cycles accents.

### Typography

- **Heading / Body / UI Font:** Inter, locally bundled as woff2 via `next/font/local` (`--font-sans`, weights 400 & 600), with system fallbacks `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`.
- **Metadata / Code Font:** System `ui-monospace` stack (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`).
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

**Density targets:** nav item 32 px (40 px in the phone drawer); list row 32–34 px; card header ≈ 33 px.

### Radii

| Token | Value | Usage |
|-------|-------|-------|
| `--radius-card` / `rounded-lg` | `12px` | Cards, panels, dialogs |
| `--radius-control` / `rounded-md` | `9px` | Buttons, inputs, menu items |
| `rounded-full` / `--radius-pill` | `9999px` | Status dots, avatars, small pills, progress bars |

### Shadow Depths

Theme-scoped subtle shadows live in `globals.css` (`--shadow-card`, `--shadow-pop`, `--shadow-dialog`); Tailwind exposes `shadow-card`, `shadow-pop`, `shadow-dialog`. Dark themes use low-alpha black shadows, light themes low-alpha warm/cool-tinted shadows. Cards stay soft and solid; overlays use `--elevated`. No `shadow-xl`, no decorative glow.

---

## Component Specs

### Buttons

```css
/* Primary — always --btn + --btn-fg (NOT pastel --accent) */
.btn-primary {
  background: rgb(var(--btn));
  color: rgb(var(--btn-fg));
  border-radius: var(--radius-control);
  font-family: var(--font-sans);
  font-weight: 500;
  transition: background-color 150ms ease, color 150ms ease;
  cursor: pointer;
}

/* Secondary / outline */
.btn-outline {
  background: transparent;
  color: rgb(var(--fg));
  border: 1px solid rgb(var(--line));
  border-radius: var(--radius-control);
  transition: background-color 150ms ease;
  cursor: pointer;
}
.btn-outline:hover { background: rgb(var(--hover)); }
```

Sizes: sm `h-7 px-2.5 text-xs`, md `h-9 px-3.5 text-[13px]`, lg `h-10 px-4 text-sm`, icon `h-8 w-8`. Destructive buttons use a tinted hairline (`border-bad/80 bg-bad/10 text-fg`) so text stays AA in every theme.
Focus: global `*:focus-visible` ring, plus `focus-visible:outline-accent-strong` (`--accent-strong`, 2 px, 2 px offset). Never use pastel `--accent` for focus rings.

### Cards

```css
.card {
  background: rgb(var(--card));
  border: 1px solid rgb(var(--line));
  border-radius: var(--radius-card);
  padding: 16px;
  box-shadow: var(--shadow-card);
}
```

Secondary cards use `bg-card-2`; no glass/blur. Card headers: `flex flex-col justify-center gap-0.5 border-b border-line px-3 py-2` (~33 px tall, 13 px title); content `p-3`.

### Inputs

```css
.input {
  height: 36px;
  width: 100%;
  background: rgb(var(--input));
  color: rgb(var(--fg));
  border: 1px solid rgb(var(--line));
  border-radius: var(--radius-control);
  padding: 0 12px;
  font-size: 13px;
  transition: border-color 150ms ease;
}
.input::placeholder { color: rgb(var(--muted)); }
.input:focus-visible {
  outline: 2px solid rgb(var(--accent-strong));
  outline-offset: 2px;
}
.input[aria-invalid="true"] { border-color: rgb(var(--danger)); }
```

### Selection & rows

- Hover rows `bg-hover`; pressed `bg-active`; selected `bg-selection`.
- Sidebar uses `bg-sidebar` separated by `border-line`; the active nav item has medium weight, an `accent-strong` icon, and a `bg-active` highlight with a 3 px `accent-strong` left bar. The highlight is one element that slides between items.

### Modals / Dialogs

```css
.modal {
  background: rgb(var(--elevated));
  border: 1px solid rgb(var(--line));
  border-radius: var(--radius-card);
  padding: 16px;
  box-shadow: var(--shadow-dialog);
}
.modal-overlay { background: rgb(3 6 12 / 0.62); }
```

### Tab strip (Zed-style)

- Sticky 32 px strip directly below the 44 px top bar (`top-11`); hairline bottom border, hairline separators, dense tabs, active tab accent top marker and `bg-bg`.
- Shows visited routes (from the shared `NAV` registry); Home (`/`) is pinned and not closable.
- Closing the active tab navigates to its neighbor (or Home); closing others just removes them.
- Open tab set persists in `localStorage` (`my-day:tabs`) so the offline desktop client reopens the same working set.
- Close buttons reveal on hover/focus and are always visible on the active tab; each has an i18n `aria-label`.

### Badges

Tones: accent / success / danger / warning / muted / outline. `font-mono tabular-nums`, 10 px, `rounded-[3px]`, 1 px hairline border. Accent badges use `border-accent-strong/40 bg-accent/15 text-accent-strong`; functional tones use their token text on a `/15` tint. Color is never the only signal. The shared Tailwind metadata helper is exported as `metaClass` (`font-mono tabular-nums`) from `@my-day/ui`; CSS also exposes `.num`.

---

## Style Guidelines

**Style:** RustyFiles / Zed (GPUI) — flat, dense, hairline-driven productivity tool

**Keywords:** Flat token surfaces, 1 px hairline, dense, compact, monospace metadata, themeable (5 themes), 6 accents, high contrast, tool-like, no glass, no blur

**Best For:** Personal productivity apps, desktop-class tool UIs, offline local-first applications

**Key Effects:** 160–240 ms entrance motion on shared easing tokens, sliding sidebar active bar, 30 ms dashboard stagger, drawn checkbox + reversible task-row collapse, scale/fade modals (faster exit), shimmer skeletons, streaming AI caret, 2 px `accent-strong` focus ring, `prefers-reduced-motion` respected

### Page Pattern

**Pattern Name:** Tool-first workspace

- **Layout:** Dense sidebar (`w-[13.5rem]` / 216 px, collapsible to `w-14` / 56 px icon rail, `bg-sidebar`), 44 px sticky top bar with breadcrumbs, ⌘K palette trigger, theme toggle, accent cycle button, notifications, account menu; sticky 32 px Zed-style tab strip for opened routes below it.
- **Content:** Max-width content column (`max-w-6xl`) with `gap-6`, dense cards and lists separated by 1 px hairlines.
- **Navigation:** Grouped sidebar (Workspace / Insights), active item uses `bg-active` + `font-medium` + left accent-strong bar; icons use `text-accent-strong` when active.

---

## Motion

**Style tier:** Subtle (3/10) — motion conveys state, never decorates.

```css
--ease: cubic-bezier(0.22, 1, 0.36, 1); /* entrances */
--ease-in: cubic-bezier(0.4, 0, 1, 1);  /* exits — ~30% faster */
--t-fast: 160ms; --t-base: 240ms; --t-slow: 340ms;
```

- Animate transform/opacity only (plus the one task-row collapse via max-height); GPU-friendly, 60 fps.
- Sidebar/nav: the active highlight slides between items (`transform`, `var(--t-base) var(--ease)`). On hover the icon scales to 1.1 and the label moves 2 px (`var(--t-fast)`). Collapsing animates the width (`var(--t-base)`) while labels fade (`var(--t-fast)`); icons keep their position and labels stay in the DOM as link names. Mobile drawer: `drawer-in`, and a faster `drawer-out`; it is `inert` while closing.
- Dashboard entrance: stable `data-enter` keys, opacity + y8→0, `var(--t-base) var(--ease)`, 30 ms stagger capped at 8, runs once on mount.
- Card hover: `translateY(-2px)` + hairline border shift + subtle shadow, `var(--t-fast)`; press back to 0.
- Task completion: checkbox SVG check draws via `stroke-dashoffset` (`var(--t-base)` + 60 ms), label strike/color, row collapses after ~500 ms (`var(--t-slow)`, max-height/opacity) when completed items hide; reversible.
- Modal & dropdown: native `<dialog>` backdrop fade + panel scale(.96)/y6→1 (`var(--t-base)`); close reverses faster (`var(--t-fast)`, `--ease-in`). Dropdown `dropdown-in` scale(.98)/y-4 from top (`var(--t-fast)`).
- Progress rings/counters: rAF count-up ~800 ms and SVG dashoffset; numeric values settle instantly under reduced motion.
- Calendar: view change crossfade + x8 slide (`view-in`); @dnd-kit drag/drop between days with keyboard sensor and a "Move to…" select fallback (WCAG 2.5.7).
- Toast: `toast-in` (`var(--t-base)`), `toast-out` faster fade+y (`var(--t-fast)` `--ease-in`), bottom-right stack, auto-dismiss 4 s, pause on hover/focus, `aria-live="polite"`.
- Skeleton: shimmer sweep 1.1 s, cross-fade `.animate-content-in` to real content (`var(--t-base)`), box sizes reserved.
- AI: streamed chunks fade in (`var(--t-fast)`), blinking pure-CSS caret while streaming, three-dot pulse before first token.
- Charts: Recharts enter animation 500 ms, disabled under reduced motion.
- No scroll-jacking, no parallax, no decorative ambient backgrounds.
- `@media (prefers-reduced-motion: reduce)` collapses all animation/transition durations/delays to `0.01 ms`/`0 ms` and forces staggered/overlay elements to final state; rAF loops (`useCountUp`) gate on `matchMedia` and jump to final values.
- Tailwind `motion-reduce:animate-none` on skeletons, `motion-reduce:transition-none` on animated transitions.

---

## Accessibility

- **WCAG AA contrast per theme:** body/secondary/muted text and `--btn-fg` on `--btn` verified ≥ 4.5:1 for all 5 themes; all 6 accents use dark `#1A1A1A` button text (≥ 4.5:1); pastel `--accent` is reserved for fills/rings/selection, and `--accent-strong` is used for focus rings and accent text/icons (≥ 3:1 UI, ≥ 4.5:1 text on cards).
- **Focus rings:** global `*:focus-visible { outline: 2px solid rgb(var(--accent-strong)); outline-offset: 2px; }`; component-level `focus-visible:ring-accent-strong` / `outline-accent-strong`.
- **Scroll padding:** `html { scroll-padding-top: 5.5rem; }` so focus is not obscured by the sticky top bar.
- **Semantic HTML:** native `<dialog>` modals, `role="menu"` / `menuitem`, `role="progressbar"`, `aria-current="page"`, `aria-pressed`.
- **Reduced motion:** respected globally.
- **Status:** text labels paired with color (badges carry text; color never the only signal).

---

## Anti-Patterns (Do NOT Use)

- ❌ Glassmorphism / `.glass` / backdrop-blur panels (legacy `.glass` is neutralized to a flat hairline card)
- ❌ Large decorative shadows or shadows that ignore theme tokens
- ❌ Pastel `--accent` with white/dark text on solid buttons (use `--btn` + `--btn-fg`)
- ❌ Focus rings using `--accent` instead of `--accent-strong`
- ❌ External font CDNs or any new network dependency
- ❌ Emojis as icons — use SVG (Lucide)
- ❌ Missing `cursor-pointer` on clickable elements
- ❌ Layout-shifting hover transforms
- ❌ Low contrast text — maintain 4.5:1 minimum
- ❌ Invisible focus states
- ❌ Ignoring `prefers-reduced-motion`

---

## Pre-Delivery Checklist

- [ ] All tokens in `globals.css` use `"R G B"` channels and match the 5-theme × 6-accent AA-corrected maps
- [ ] Solid buttons/selected chips use `bg-btn text-btn-fg`; accent text/icons use `text-accent-strong`
- [ ] Focus rings use `--accent-strong`
- [ ] Flat token surfaces + 1 px `border-line` hairlines
- [ ] Dense spacing: nav 32 px, rows 32–34 px, card header ≈ 33 px
- [ ] Radii: cards 12 px, controls 9–10 px, pills full
- [ ] Numbers/times/counts/streaks/badges/KPIs use `font-mono tabular-nums`
- [ ] Theme + accent persist in `localStorage`; inline head script prevents flash
- [ ] Settings has independent 5-theme and 6-accent pickers
- [ ] Zero new network requests / external fonts (offline Electron safe)
- [ ] WCAG AA contrast verified across all 5 themes × 6 accents
- [ ] Visible `accent-strong` `:focus-visible` rings
- [ ] `prefers-reduced-motion` respected
- [ ] ⌘K palette, theme switching, i18n, and all existing flows intact
- [ ] No emojis used as icons (Lucide SVG only)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Responsive at 375 / 768 / 1024 / 1440 px; no horizontal scroll on mobile
