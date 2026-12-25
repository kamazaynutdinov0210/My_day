import type { Config } from "tailwindcss";

const c = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: c("bg"),
        sidebar: c("sidebar"),
        card: c("card"),
        "card-2": c("card-2"),
        elevated: c("elevated"),
        input: c("input"),
        hover: c("hover"),
        active: c("active"),
        line: c("line"),
        control: c("control"),
        selection: c("selection"),
        fg: c("fg"),
        "fg-2": c("fg-2"),
        muted: c("muted"),
        accent: c("accent"),
        "accent-strong": c("accent-strong"),
        btn: c("btn"),
        "btn-fg": c("btn-fg"),
        success: c("success"),
        warning: c("warning"),
        danger: c("danger"),
        info: c("info"),
        priority: c("priority"),
        // Backwards-compatible aliases (existing pages/primitives)
        surface: c("surface"),
        raised: c("raised"),
        "accent-fg": c("accent-fg"),
        good: c("good"),
        bad: c("bad"),
        warn: c("warn"),
      },
      fontFamily: {
        sans: ["var(--font-sans-cyrillic)", "var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      borderRadius: {
        DEFAULT: "var(--radius-control)",
        md: "var(--radius-control)",
        lg: "var(--radius-card)",
        xl: "14px",
        "2xl": "16px",
      },
      // Elevation scale tied to theme tokens in globals.css (MASTER.md shadow levels).
      boxShadow: {
        card: "var(--shadow-card)",
        pop: "var(--shadow-pop)",
        dialog: "var(--shadow-dialog)",
      },
    },
  },
  plugins: [],
};

export default config;
