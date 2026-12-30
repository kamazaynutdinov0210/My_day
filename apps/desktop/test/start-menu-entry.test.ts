import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keepStartMenuEntry } from '../src/start-menu-entry';

let dir: string;
let entry: string;
let installed: string;
let portable: string;
let temporary: string;

/** In these tests an entry is a text file: the first line is the program it opens, the second one stands for the rest. */
const write = (program: string, rest = 'icon and id') => writeFileSync(entry, `${program}\n${rest}`);
const programOf = (file: string) => readFileSync(file, 'utf8').split('\n')[0]!;
const keep = (program = portable) => keepStartMenuEntry(entry, program, programOf, temporary);

const create = (program: string) => {
  mkdirSync(path.dirname(program));
  writeFileSync(program, '');
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'myday-entry-'));
  entry = path.join(dir, 'My Day.lnk');
  installed = path.join(dir, 'installed', 'My Day.exe');
  temporary = path.join(dir, 'temporary');
  portable = path.join(temporary, 'My Day.exe');
  for (const program of [installed, portable]) create(program);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('keepStartMenuEntry', () => {
  it('removes the entry that Windows pop-ups made for the portable edition', () => {
    const putBack = keep();
    write(portable);
    putBack();
    expect(existsSync(entry)).toBe(false);
  });

  it('gives the installed program its entry back, just as it was', () => {
    write(installed, 'its own icon');
    const putBack = keep();
    write(portable);
    putBack();
    expect(readFileSync(entry, 'utf8')).toBe(`${installed}\nits own icon`);
  });

  it('leaves the entry alone when My Day was installed in the meantime', () => {
    const putBack = keep();
    write(installed);
    putBack();
    expect(programOf(entry)).toBe(installed);
  });

  it('changes nothing when there was no pop-up', () => {
    expect(keep()).not.toThrow();
    expect(existsSync(entry)).toBe(false);
    write(installed);
    keep()();
    expect(programOf(entry)).toBe(installed);
  });

  // Windows was switched off while the portable edition was open, so the entry stayed.
  it.each([
    ['this copy', () => portable],
    ['a copy that no longer exists', () => path.join(dir, 'gone', 'My Day.exe')],
  ])('does not bring back an entry that %s left behind', (_name, left) => {
    write(left());
    const putBack = keep();
    write(portable);
    putBack();
    expect(existsSync(entry)).toBe(false);
  });

  // The portable edition of any other program hands its environment on to the programs that it starts.
  it.each(['installed', 'temporary files'])('never touches the entry of a program that stays: %s', (folder) => {
    const program = path.join(dir, folder, 'My Day.exe');
    if (!existsSync(program)) create(program);
    const putBack = keep(program);
    write(program);
    putBack();
    expect(programOf(entry)).toBe(program);
  });

  it('lets the program end when the entry cannot be changed', () => {
    expect(keepStartMenuEntry(path.join(dir, 'missing.lnk'), portable, () => portable, temporary)).not.toThrow();
  });

  // Only Windows takes both ways of writing for the same file.
  it.runIf(process.platform === 'win32')('knows the program again when Windows writes its path in another way', () => {
    temporary = path.join(dir, 'Temporary');
    const putBack = keep();
    write(path.join(dir, 'TEMPORARY', 'my day.EXE'));
    putBack();
    expect(existsSync(entry)).toBe(false);
  });
});
