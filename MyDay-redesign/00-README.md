# My Day — redesign bundle

Everything produced in this session, for your other coders.

## Previews (open in a browser)
- `01-mockup-rustyfiles-restyle.html` — Today dashboard in the rustyfiles/Zed
  look. Slate (default) + Amber accent toggle, top-right.
- `02-motion-demo.html` — nine triggerable animations (hover / Replay). Respects
  reduced-motion.
- `03-theme-system.html` — all 5 themes × 6 accents, live switcher. Its embedded
  THEMES/ACCENTS maps are the AA-corrected hex source of truth.

## Coder prompts (hand to implementers; each is self-contained)
- `04-coder-prompt-restyle.md` — flat/hairline/dense re-skin + slate/amber tokens.
- `05-coder-prompt-animations.md` — the 14-item animation system (Essential→Optional).
- `06-coder-prompt-theme-system.md` — 5 themes × 6 accents, with the AA fixes.

## Skills (save in Claude if your org allows)
- `ui-ux-pro-max.skill` — the design-intelligence database skill.
- `rust-anything.skill` — Rust porting/migration skill (needs the rust-anything
  CLI/MCP tool installed to actually run; guidance works standalone).

## Key decisions from this session
- Distribution: **desktop-only** (Windows .exe + portable). No Vercel/Render
  needed. (If you ever host a web version: Render, not Vercel.)
- Constraint baked into every prompt: **offline app → no network fonts/CDNs/deps**
  (bundle locally). Only new runtime dep suggested: @dnd-kit for calendar drag.
- Palette validated by UI/UX Pro Max: App Shell + Minimalism & Swiss + Inter +
  subtle motion; dark = slate + one accent.
- All theme colors corrected to WCAG AA (6 text/button pairs were failing).

Verify every change the way CI does — clean env:
`pnpm lint && pnpm typecheck && pnpm test && pnpm build` from the repo root.
