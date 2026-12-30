/**
 * The packaged My Day writes an entry for itself into the Start menu, because Windows shows pop-ups only for a program
 * that has one. A script that starts a build must not take the entry away from an installed My Day: this notes the
 * entry and puts it back when the script ends. Returns the file of the entry.
 */
import fs from 'node:fs';
import path from 'node:path';

export function keepStartMenuEntry(exe) {
  const file = path.join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${path.basename(exe, '.exe')}.lnk`);
  const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
  process.on('exit', () => {
    if (before) fs.writeFileSync(file, before);
    else fs.rmSync(file, { force: true });
  });
  return file;
}
