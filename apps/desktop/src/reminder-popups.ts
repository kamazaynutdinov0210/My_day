/**
 * Windows pop-ups for reminders and habits. The page sends the unread notes of the signed-in person at every look
 * (apps/web/src/components/reminder-popups.tsx); this class decides which of them are new and what a click opens.
 * It imports nothing from Electron, so it can be tested without a window.
 */
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

/** Windows shows pop-ups only for a program with this id in the Start menu. Same as `appId` in electron-builder.yml. */
export const APP_ID = 'app.myday.desktop';
/** Lets Windows find the program again when a pop-up is clicked. Any fixed number does, as long as it stays the same. */
export const POPUP_CLSID = '{3BA2AB84-516A-4F05-B34D-702224A71CA3}';

export interface ReminderNote {
  id: string;
  title: string;
  body: string;
  /** Page of the app that a click opens. */
  path: string;
  createdAt: string;
}

/** The part of Electron's Notification that is used here. */
export interface Popup {
  once(event: 'action', listener: () => void): unknown;
  on(event: 'failed', listener: (event: unknown, error: string) => void): unknown;
  show(): void;
  close(): void;
}

/** What a click leads to. No id when the pop-up stood for several notes. */
export interface PopupTarget {
  id: string | null;
  path: string;
}

/** More notes than this at once (after a weekend, for example) share one pop-up instead of covering the screen. */
const MOST_AT_ONCE = 3;
/** Windows shows about four lines, and refuses a pop-up that is too long. */
const MOST_NAMES = 5;

/** Text inside the XML below, without the signs that XML does not allow. */
function xmlText(text: string): string {
  return text
    .replace(/[^\t\n\r\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/gu, '')
    .replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
}

type PopupText = Pick<ReminderNote, 'id' | 'title' | 'body'>;

/**
 * What Windows draws. A "reminder" stays until the person closes it and also comes through "Do not disturb".
 *
 * Electron could write this too, but then it reports "Close" and a press on the pop-up in the same way, as a click, and
 * closing a reminder would open My Day. With this `launch` text a press on the pop-up is an "action" instead. "Close"
 * stays with Windows ("dismiss"), so it also works on a pop-up that was left behind, and does not start My Day for it.
 */
function toastXml({ id, title, body }: PopupText, close: string): string {
  return (
    `<toast scenario="reminder" launch="type=action&amp;action=0&amp;tag=${xmlText(id)}"><visual><binding template="ToastGeneric">` +
    `<text>${xmlText(title)}</text><text>${xmlText(body)}</text></binding></visual>` +
    `<actions><action activationType="system" arguments="dismiss" content="${xmlText(close)}"/></actions></toast>`
  );
}

function isNote(value: unknown): value is ReminderNote {
  if (!value || typeof value !== 'object') return false;
  const note = value as Record<string, unknown>;
  return ['id', 'title', 'body', 'path', 'createdAt'].every((key) => typeof note[key] === 'string');
}

export class ReminderPopups {
  /** Every note shown since the start, with its pop-up: Electron no longer reports a click on one that was let go. */
  private readonly shown = new Map<string, Popup>();
  private readonly startedAt: number;

  constructor(
    private readonly shell: {
      /** `id` is the tag by which Electron finds the pop-up that was pressed. */
      create: (options: { id: string; toastXml: string }) => Popup;
      open: (target: PopupTarget) => void;
      /** Windows did not show a pop-up; it says why. */
      refused: (error: string) => void;
      startedAt?: number;
    },
  ) {
    this.startedAt = shell.startedAt ?? Date.now();
  }

  /** `payload` is `{ heading, close, notes }` from the page, the newest note first. Notes from before the start had their turn. */
  show(payload: unknown): void {
    const { heading, close, notes } = (payload ?? {}) as { heading?: unknown; close?: unknown; notes?: unknown };
    const button = typeof close === 'string' ? close : 'Close';
    const fresh = (Array.isArray(notes) ? notes.filter(isNote) : [])
      .filter((note) => !this.shown.has(note.id) && Date.parse(note.createdAt) >= this.startedAt)
      .reverse();

    if (fresh.length > MOST_AT_ONCE) {
      const names = fresh.slice(0, MOST_NAMES).map((note) => note.title);
      if (fresh.length > MOST_NAMES) names.push('…');
      const text = { id: fresh[0]!.id, title: typeof heading === 'string' ? heading : 'My Day', body: names.join(' · ') };
      const popup = this.popUp(text, button, { id: null, path: '/notifications' });
      for (const note of fresh) this.shown.set(note.id, popup);
      return;
    }
    for (const note of fresh) this.shown.set(note.id, this.popUp(note, button, { id: note.id, path: note.path }));
  }

  /** A pop-up that outlives the program would start it again, but no longer lead to its page. */
  closeAll(): void {
    for (const popup of this.shown.values()) popup.close();
  }

  private popUp(text: PopupText, close: string, target: PopupTarget): Popup {
    const popup = this.shell.create({ id: text.id, toastXml: toastXml(text, close) });
    // Only once, because Windows reports every press twice.
    popup.once('action', () => this.shell.open(target));
    popup.on('failed', (_event, error) => this.shell.refused(error));
    popup.show();
    return popup;
  }
}

/** The switches for notifications in the Windows settings: one for all programs, and one for My Day. */
const SWITCHES = [
  ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications', 'ToastEnabled'],
  [`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\${APP_ID}`, 'Enabled'],
] as const;

async function readRegistry(key: string, name: string): Promise<string> {
  const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  return (await promisify(execFile)(reg, ['query', key, '/v', name], { windowsHide: true })).stdout;
}

/** Whether Windows lets the pop-ups through. It writes a switch down only once it was touched; until then it is on. */
export async function popupsAllowed(read = readRegistry): Promise<boolean> {
  const answers = await Promise.all(SWITCHES.map(([key, name]) => read(key, name).catch(() => '')));
  return !answers.some((answer) => /REG_DWORD\s+0x0\s*$/.test(answer));
}
