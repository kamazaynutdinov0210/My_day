import { containsInsensitive } from './sqlite-compat';

/** Words that get both first-letter cases tried; later words are matched as typed or fully upper/lower. */
const MAX_CASED_WORDS = 5;
const HAS_NON_ASCII = /[\u0080-\uffff]/;

/**
 * SQLite's LIKE folds case for ASCII only, so "молоко" would not match
 * "Молоко". Prisma cannot register a Unicode-aware function, so the SQLite
 * build asks for the spellings people actually type: each word with a lower or
 * upper first letter, plus the all-lower and all-upper forms. Irregular case
 * inside a word ("мОлоко") still needs an exact match.
 */
export function caseVariants(term: string): string[] {
  if (!HAS_NON_ASCII.test(term)) return [term];
  const lower = term.toLocaleLowerCase();
  const variants = new Set<string>([term, lower, term.toLocaleUpperCase()]);

  // Splitting on a capture group keeps the separators at the odd indexes.
  const pieces = lower.split(/(\s+)/);
  const wordIndexes = pieces
    .map((_, index) => index)
    .filter((index) => index % 2 === 0 && HAS_NON_ASCII.test(pieces[index]!))
    .slice(0, MAX_CASED_WORDS);
  for (let mask = 1; mask < 2 ** wordIndexes.length; mask += 1) {
    const next = [...pieces];
    wordIndexes.forEach((pieceIndex, bit) => {
      if (mask & (1 << bit)) next[pieceIndex] = capitalize(pieces[pieceIndex]!);
    });
    variants.add(next.join(''));
  }
  return [...variants];
}

function capitalize(word: string): string {
  const [first = '', ...rest] = word;
  return first.toLocaleUpperCase() + rest.join('');
}

type TextFilter = ReturnType<typeof containsInsensitive>;

/** `OR` conditions that match `term` in any of `fields`, ignoring case on both databases. */
export function searchFilters<F extends string>(
  fields: readonly F[],
  term: string,
  sqlite: boolean,
): Partial<Record<F, TextFilter>>[] {
  const terms = sqlite ? caseVariants(term) : [term];
  return fields.flatMap((field) =>
    terms.map((value) => ({ [field]: containsInsensitive(value, sqlite) }) as Partial<Record<F, TextFilter>>),
  );
}
