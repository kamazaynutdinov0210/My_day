import { describe, expect, it } from 'vitest';
import { caseVariants, searchFilters } from './search-filter';

/** SQLite LIKE semantics: only ASCII letters are case-insensitive. */
const asciiFold = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const finds = (term: string, text: string) =>
  caseVariants(term).some((variant) => asciiFold(text).includes(asciiFold(variant)));

describe('search filters', () => {
  it('finds Cyrillic text regardless of case', () => {
    expect(finds('молоко', 'Молоко')).toBe(true);
    expect(finds('МОЛОКО', 'купить молоко')).toBe(true);
    expect(finds('молоко', 'КУПИТЬ МОЛОКО')).toBe(true);
    expect(finds('хлеб для анны', 'Купить хлеб для Анны')).toBe(true);
    expect(finds('анна иванова', 'Позвонить: Анна Иванова')).toBe(true);
    expect(finds('молоко', 'Масло')).toBe(false);
  });

  it('keeps ASCII terms as a single condition', () => {
    expect(caseVariants('Buy milk')).toEqual(['Buy milk']);
  });

  it('bounds the number of conditions for long phrases', () => {
    expect(caseVariants('а б в г д е ж з и к л м').length).toBeLessThanOrEqual(35);
  });

  it('uses the PostgreSQL insensitive mode only on PostgreSQL', () => {
    expect(searchFilters(['title', 'content'], 'Milk', false)).toEqual([
      { title: { contains: 'Milk', mode: 'insensitive' } },
      { content: { contains: 'Milk', mode: 'insensitive' } },
    ]);
    expect(searchFilters(['title'], 'Milk', true)).toEqual([{ title: { contains: 'Milk' } }]);
  });
});
