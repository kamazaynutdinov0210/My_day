# My Day — theme system prompt (5 themes × 6 accents)

Preview: `03-theme-system.html`. Its embedded `THEMES` and `ACCENTS` JS maps are the
WCAG-AA-CORRECTED source of truth for every hex — use those, not the originally
proposed palette (six text/button pairs failed AA and were fixed).

## AA fixes applied (keep these; don't revert to raw spec)
- Light-theme solid buttons use a DARKENED accent-strong + white text:
  Cream #566348, Mist #4C6D6F, Porcelain #4F6A8A (→ 5.6–6.4:1). Pastel --accent
  is for fills/rings/links/selection only.
- Muted text darkened in light (Cream #776C5B, Mist #5F7072, Porcelain #6E7580),
  lightened in dark (Midnight #868B92, Graphite #888E97) → ≥4.5:1.
- Secondary text: Cream #6E6253, Porcelain #6A727C.
- The 6 selectable accents use dark (#1A1A1A) button text — white fails AA on all.
- Focus rings use --accent-strong (pastel --accent fails 3:1 on Cream).

---

Add the full theming system to apps/web: 5 themes (Cream, Midnight, Mist,
Porcelain, Graphite) × 6 user-selectable accents (Sage, Lavender, Ocean,
Terracotta, Amber, Rose). Offline app → pure CSS tokens, no network deps.

TOKENS — globals.css, keep "R G B" channel format (convert the artifact hex).
Full set per theme:
  --bg --sidebar --card --card-2 --elevated --input --hover --active
  --fg --fg-2 --muted --line --selection
  --accent --accent-strong --btn --btn-fg
  --success --warning --danger --info --priority
Alias to existing names so current components don't break: --surface→--card,
--raised→--elevated, --accent-fg→--btn-fg (keep --fg/--muted/--line/--accent).
Add the new names to tailwind.config colors.

STRUCTURE:
  :root, [data-theme="midnight"] { …default… }
  [data-theme="cream"]{…} [data-theme="mist"]{…}
  [data-theme="porcelain"]{…} [data-theme="graphite"]{…}
  /* accent overrides theme accent + button, dark text (AA for all six) */
  [data-accent="sage"]      { --accent:137 151 124; --accent-strong:137 151 124; --btn:137 151 124; --btn-fg:26 26 26; }
  [data-accent="lavender"]  { …#A99AB8… }
  [data-accent="ocean"]     { …#6685A0… }
  [data-accent="terracotta"]{ …#B98268… }
  [data-accent="amber"]     { …#C3A46F… }
  [data-accent="rose"]      { …#C39B91… }
Apply on <html> via dataset.theme / dataset.accent (same as themePreference today).

SHARED DESIGN RULES (every theme):
- Radius 10–16px (cards ~12, buttons ~9–10, inputs ~9, pills 999px).
- Cards: soft solid surfaces; shadows very subtle/diffused. Sidebar = distinct
  --sidebar surface separated by border.
- Primary button = solid --btn + --btn-fg. Secondary = transparent + 1px --line,
  hover --hover. Inputs = --input; focus ring 2px --accent-strong.
- Dividers = --line (low contrast). Gradients optional/extremely subtle.
  Glass/backdrop-blur ONLY on floating overlays (palette, dropdowns).
- Hover rows --hover; pressed --active; selected --selection.

FUNCTIONAL COLORS: per-theme --success/--warning/--danger/--info/--priority from
the artifact map — same meaning across themes. Use for task status, reminders,
deadlines, notifications, analytics.

PERSISTENCE & DEFAULT (offline): store theme + accent in localStorage; apply via
inline <head> script to avoid flash. First run: prefers-color-scheme → Porcelain
(light) or Graphite (dark); accent = none. Settings gets a 5-theme picker + a
6-accent picker, independent.

VERIFY (clean env): pnpm lint && pnpm typecheck && pnpm test && pnpm build.
All 5×6 combos; no flash on reload; re-run a contrast check on any changed value
(4.5:1 text, 3:1 UI); no new network request.
Commit: `feat(web): 5-theme × 6-accent token system (AA-corrected), Settings pickers`
