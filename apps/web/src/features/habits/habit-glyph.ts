/** Word icon names stored for habits (the "star" preset, older data) and the glyph shown for them. */
const NAMED_GLYPHS: Record<string, string> = { star: "★" };

/**
 * The text shown in a habit's icon chip. Stored values stay as they are; a word such as
 * "star" or "run" would otherwise render as the literal word inside a 20–24px chip.
 */
export function habitGlyph(icon: string | null | undefined): string {
  const value = icon?.trim();
  if (!value) return "•";
  const named = NAMED_GLYPHS[value.toLowerCase()];
  if (named) return named;
  if (/^[a-z]{2,}$/i.test(value)) return value[0]!.toUpperCase();
  return value;
}
