import { readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The path of an existing file as Windows itself writes it. The same path can also come shortened or in capitals. */
function realPath(file: string): string | null {
  try {
    return realpathSync.native(file);
  } catch {
    return null;
  }
}

/**
 * Windows shows pop-ups only for a program with an entry in the Start menu, so Electron writes one for the running
 * program. The portable edition runs from a temporary folder: once it has ended, that entry leads nowhere, and it may
 * have taken the place of the entry of an installed My Day. Call this before Electron writes; the answer puts the
 * entry back as it was. `programOf` reads which program an entry opens. A program outside of the `temporary` folder
 * stays, and so does its entry: then the answer does nothing.
 */
export function keepStartMenuEntry(entry: string, program: string, programOf: (entry: string) => string, temporary: string): () => void {
  const self = realPath(program);
  const folder = realPath(temporary);
  if (!self || !folder || !self.startsWith(folder + path.sep)) return () => {};

  const leadsTo = () => {
    try {
      return realPath(programOf(entry));
    } catch {
      return null;
    }
  };
  const before = leadsTo();
  // One that leads nowhere, or here, was left by a portable edition that had no chance to put it back.
  const kept = before && before !== self ? readFileSync(entry) : null;

  return () => {
    if (leadsTo() !== self) return;
    try {
      if (kept) writeFileSync(entry, kept);
      else rmSync(entry);
    } catch {
      // It stays until the next portable start, which takes it for a left-over.
    }
  };
}
