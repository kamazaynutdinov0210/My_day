import { describe, expect, it } from 'vitest';
import {
  expandOccurrences,
  isOccurrenceStart,
  parseRecurrence,
  remapOccurrenceStarts,
  type SeriesLike,
} from './recurrence';

function series(partial: Partial<SeriesLike>): SeriesLike {
  return {
    startAt: new Date('2026-01-05T09:00:00.000Z'),
    endAt: new Date('2026-01-05T10:00:00.000Z'),
    timezone: 'UTC',
    recurrenceFreq: 'WEEKLY',
    recurrenceRule: null,
    ...partial,
  };
}

describe('parseRecurrence', () => {
  it('parses freq from the enum when no RRULE is present', () => {
    expect(parseRecurrence('DAILY', null)).toEqual({ freq: 'DAILY', interval: 1, count: null, until: null });
  });

  it('parses INTERVAL, COUNT and UNTIL from an RRULE string', () => {
    const cfg = parseRecurrence('CUSTOM', 'FREQ=WEEKLY;INTERVAL=2;COUNT=5');
    expect(cfg).toEqual({ freq: 'WEEKLY', interval: 2, count: 5, until: null });
  });

  it('parses a basic-format UNTIL', () => {
    const cfg = parseRecurrence('WEEKLY', 'FREQ=WEEKLY;UNTIL=20260331T000000Z');
    expect(cfg?.until?.toISOString()).toBe('2026-03-31T00:00:00.000Z');
  });

  it('returns null for NONE and unknown frequencies', () => {
    expect(parseRecurrence('NONE', null)).toBeNull();
    expect(parseRecurrence('CUSTOM', null)).toBeNull();
    expect(parseRecurrence('CUSTOM', 'INTERVAL=3')).toBeNull();
  });
});

describe('expandOccurrences', () => {
  it('expands a weekly series inside the window only', () => {
    const occ = expandOccurrences(
      series({}),
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-02-01T00:00:00.000Z'),
    );
    expect(occ.map((o) => o.startAt.toISOString())).toEqual([
      '2026-01-05T09:00:00.000Z',
      '2026-01-12T09:00:00.000Z',
      '2026-01-19T09:00:00.000Z',
      '2026-01-26T09:00:00.000Z',
    ]);
    expect(occ[0].endAt.toISOString()).toBe('2026-01-05T10:00:00.000Z');
  });

  it('keeps 09:00 local across the America/New_York spring-forward gap', () => {
    // DST starts 2026-03-08; a 09:00 local weekly event must stay at 09:00
    // local, i.e. shift from 14:00Z (EST) to 13:00Z (EDT).
    const occ = expandOccurrences(
      series({
        startAt: new Date('2026-03-01T14:00:00.000Z'), // 09:00 EST
        endAt: new Date('2026-03-01T15:00:00.000Z'),
        timezone: 'America/New_York',
        recurrenceRule: 'FREQ=WEEKLY;COUNT=3',
      }),
      new Date('2026-02-01T00:00:00.000Z'),
      new Date('2026-04-01T00:00:00.000Z'),
    );
    expect(occ.map((o) => o.startAt.toISOString())).toEqual([
      '2026-03-01T14:00:00.000Z',
      '2026-03-08T13:00:00.000Z',
      '2026-03-15T13:00:00.000Z',
    ]);
  });

  it('honors COUNT and UNTIL', () => {
    const counted = expandOccurrences(
      series({ recurrenceFreq: 'DAILY', recurrenceRule: 'FREQ=DAILY;COUNT=3' }),
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-03-01T00:00:00.000Z'),
    );
    expect(counted).toHaveLength(3);

    const until = expandOccurrences(
      series({ recurrenceFreq: 'DAILY', recurrenceRule: 'FREQ=DAILY;UNTIL=20260107T090000Z' }),
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-03-01T00:00:00.000Z'),
    );
    expect(until.map((o) => o.startAt.getUTCDate())).toEqual([5, 6, 7]);
  });

  it('clamps MONTHLY day-of-month (Jan 31 → Feb 28)', () => {
    const occ = expandOccurrences(
      series({
        startAt: new Date('2026-01-31T09:00:00.000Z'),
        endAt: new Date('2026-01-31T10:00:00.000Z'),
        recurrenceFreq: 'MONTHLY',
        recurrenceRule: 'FREQ=MONTHLY;COUNT=3',
      }),
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-06-01T00:00:00.000Z'),
    );
    expect(occ.map((o) => o.startAt.toISOString())).toEqual([
      '2026-01-31T09:00:00.000Z',
      '2026-02-28T09:00:00.000Z',
      '2026-03-31T09:00:00.000Z',
    ]);
  });

  it('includes forced (moved) occurrence originals outside the window', () => {
    const occ = expandOccurrences(
      series({ recurrenceRule: 'FREQ=WEEKLY;COUNT=10' }),
      new Date('2026-01-12T00:00:00.000Z'),
      new Date('2026-01-20T00:00:00.000Z'),
      [new Date('2026-01-05T09:00:00.000Z')], // moved into the window by override
    );
    expect(occ.map((o) => o.startAt.toISOString())).toEqual([
      '2026-01-05T09:00:00.000Z',
      '2026-01-12T09:00:00.000Z',
      '2026-01-19T09:00:00.000Z',
    ]);
  });

  it('returns the single event unchanged for non-recurring series', () => {
    const occ = expandOccurrences(
      series({ recurrenceFreq: 'NONE' }),
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-02-01T00:00:00.000Z'),
    );
    expect(occ).toHaveLength(1);
    expect(occ[0].startAt.toISOString()).toBe('2026-01-05T09:00:00.000Z');
  });
});

describe('isOccurrenceStart', () => {
  it('recognizes genuine occurrence starts and rejects others', () => {
    const s = series({ recurrenceRule: 'FREQ=WEEKLY;COUNT=4' });
    expect(isOccurrenceStart(s, new Date('2026-01-05T09:00:00.000Z'))).toBe(true);
    expect(isOccurrenceStart(s, new Date('2026-01-19T09:00:00.000Z'))).toBe(true);
    expect(isOccurrenceStart(s, new Date('2026-01-06T09:00:00.000Z'))).toBe(false);
    // Beyond COUNT=4 (Jan 5, 12, 19, 26) there is no occurrence.
    expect(isOccurrenceStart(s, new Date('2026-02-02T09:00:00.000Z'))).toBe(false);
  });
});

describe('remapOccurrenceStarts', () => {
  const at = (iso: string) => new Date(iso);

  it('keeps an exception on its day when only the time of day changes', () => {
    const before = series({});
    const after = series({ startAt: at('2026-01-05T14:30:00.000Z'), endAt: at('2026-01-05T15:30:00.000Z') });
    expect(remapOccurrenceStarts(before, after, [at('2026-01-19T09:00:00.000Z')])).toEqual([at('2026-01-19T14:30:00.000Z')]);
  });

  it('follows the series when its weekday changes', () => {
    const after = series({ startAt: at('2026-01-06T09:00:00.000Z'), endAt: at('2026-01-06T10:00:00.000Z') });
    expect(remapOccurrenceStarts(series({}), after, [at('2026-01-19T09:00:00.000Z')])).toEqual([at('2026-01-20T09:00:00.000Z')]);
  });

  it('keeps the calendar day when the series starts a week later', () => {
    const after = series({ startAt: at('2026-01-12T09:00:00.000Z'), endAt: at('2026-01-12T10:00:00.000Z') });
    expect(remapOccurrenceStarts(series({}), after, [at('2026-01-19T09:00:00.000Z')])).toEqual([at('2026-01-19T09:00:00.000Z')]);
  });

  it('leaves exceptions without a matching occurrence unchanged', () => {
    const after = series({ recurrenceFreq: 'MONTHLY', startAt: at('2026-01-05T11:00:00.000Z'), endAt: at('2026-01-05T12:00:00.000Z') });
    expect(remapOccurrenceStarts(series({}), after, [at('2026-01-19T09:00:00.000Z')])).toEqual([at('2026-01-19T09:00:00.000Z')]);
  });
});
