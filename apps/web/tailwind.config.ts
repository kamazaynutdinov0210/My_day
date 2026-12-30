import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

const c = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  // Colours come from the tokens; `dark:` is only for the few places where the two kinds of theme are built differently.
  darkMode: ["variant", ":is([data-theme=\"midnight\"], [data-theme=\"graphite\"]) &"],
  theme: {
    extend: {
      colors: {
        bg: c("bg"),
        sidebar: c("sidebar"),
        card: c("card"),
        elevated: c("elevated"),
        input: c("input"),
        hover: c("hover"),
        active: c("active"),
        line: c("line"),
        control: c("control"),
        selection: c("selection"),
        track: c("track"),
        fg: c("fg"),
        "fg-2": c("fg-2"),
        muted: c("muted"),
        accent: c("accent"),
        "accent-2": c("accent-2"),
        "accent-strong": c("accent-strong"),
        btn: c("btn"),
        "btn-fg": c("btn-fg"),
        success: c("success"),
        warning: c("warning"),
        danger: c("danger"),
        info: c("info"),
        priority: c("priority"),
        // Fills only (bars, dots, event blocks). Text uses the names above.
        "tint-good": c("tint-good"),
        "tint-warn": c("tint-warn"),
        "tint-bad": c("tint-bad"),
        "tint-info": c("tint-info"),
        "tint-prio": c("tint-prio"),
        // Short names used by pages and primitives
        good: c("good"),
        bad: c("bad"),
        warn: c("warn"),
      },
      fontFamily: {
        sans: ["var(--font-sans-cyrillic)", "var(--font-sans)", "system-ui", "sans-serif"],
        // Codes, keys and file paths only. Numbers use Inter, with `tabular-nums` where they change in place or stand under each other.
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      borderRadius: {
        sm: "8px",
        DEFAULT: "var(--radius-control)",
        md: "var(--radius-control)",
        lg: "var(--radius-card)",
        xl: "24px",
        "2xl": "28px",
      },
      // Elevation scale tied to theme tokens in globals.css (MASTER.md shadow levels).
      boxShadow: {
        card: "var(--shadow-card)",
        pop: "var(--shadow-pop)",
        dialog: "var(--shadow-dialog)",
      },
    },
  },
  plugins: [
    // `cramped:` counts inside an element with `container-type: inline-size` that is too narrow for a task and its details in one line.
    plugin(({ addVariant }) => addVariant("cramped", "@container (max-width: 379px)")),
  ],
};

export default config;
