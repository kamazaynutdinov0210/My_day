import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { APP_ID, popupsAllowed, ReminderPopups } from '../src/reminder-popups';

const START = Date.parse('2026-12-28T03:00:00.000Z');

/** A Windows pop-up as Electron 45 offers it. What it reports after a press was seen on a real Windows. */
class FakePopup extends EventEmitter {
  visible = false;
  constructor(readonly options: { id: string; toastXml: string }) {
    super();
  }
  /** The lines of text, as Windows reads them. */
  get texts() {
    return [...this.options.toastXml.matchAll(/<text>(.*?)<\/text>/gs)].map(([, text]) => text);
  }
  /** Electron finds the pop-up by its tag, and reports one press twice. */
  press() {
    if (!this.options.toastXml.includes(` launch="type=action&amp;action=0&amp;tag=${this.options.id}">`)) return;
    this.emit('action');
    this.emit('action');
  }
  /** The button "Close": Electron reports it as a click. */
  pressClose() {
    this.emit('click');
  }
  show() {
    this.visible = true;
  }
  close() {
    this.visible = false;
  }
}

function setup() {
  const popups: FakePopup[] = [];
  const opened: unknown[] = [];
  const refused = vi.fn();
  const reminders = new ReminderPopups({
    create: (options) => {
      const popup = new FakePopup(options);
      popups.push(popup);
      return popup;
    },
    open: (target) => opened.push(target),
    refused,
    startedAt: START,
  });
  return { reminders, popups, opened, refused, texts: () => popups.map((popup) => popup.texts) };
}

const note = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `Title ${id}`, body: 'Reminder', path: '/reminders', createdAt: '2026-12-28T03:30:00.000Z', ...over,
});
/** What the page sends at every look: all unread notes, the newest first. */
const list = (...notes: unknown[]) => ({ heading: 'Reminders', close: 'Close', notes });

describe('ReminderPopups', () => {
  it('shows a new note, and it stays on the screen until it is closed', () => {
    const { reminders, popups } = setup();
    reminders.show(list(note('a')));
    expect(popups).toHaveLength(1);
    expect(popups[0]!.options).toEqual({
      id: 'a',
      toastXml:
        '<toast scenario="reminder" launch="type=action&amp;action=0&amp;tag=a"><visual><binding template="ToastGeneric">' +
        '<text>Title a</text><text>Reminder</text></binding></visual>' +
        '<actions><action activationType="system" arguments="dismiss" content="Close"/></actions></toast>',
    });
    expect(popups[0]!.visible).toBe(true);
  });

  it('has a button to close it that opens nothing, in the language of the page', () => {
    const { reminders, popups, opened } = setup();
    reminders.show({ ...list(note('a')), close: 'Закрыть' });
    reminders.show({ ...list(note('b')), close: undefined });
    expect(popups.map(({ options }) => /<action .*content="(.*)"\/>/.exec(options.toastXml)?.[1])).toEqual(['Закрыть', 'Close']);
    popups[0]!.pressClose();
    expect(opened).toEqual([]);
  });

  it.each([
    ['signs that mean something in XML', '<b>"A" & B</b>', '&#60;b&#62;&#34;A&#34; &#38; B&#60;/b&#62;'],
    ['other languages and small pictures', 'Полить цветы 🌱 o‘qish', 'Полить цветы 🌱 o‘qish'],
    ['signs that XML does not allow', 'A\u0000\u000bB\ud83dC\uffffD', 'ABCD'],
  ])('is not broken by %s', (_name, typed, written) => {
    const { reminders, texts } = setup();
    reminders.show(list(note('a', { title: typed, body: typed })));
    expect(texts()).toEqual([[written, written]]);
  });

  it('shows a note once, however often the page sends it', () => {
    const { reminders, texts } = setup();
    reminders.show(list(note('a')));
    reminders.show(list(note('a')));
    reminders.show(list(note('b'), note('a')));
    expect(texts()).toEqual([['Title a', 'Reminder'], ['Title b', 'Reminder']]);
  });

  it('leaves out notes from before the program was started', () => {
    const { reminders, texts } = setup();
    reminders.show(list(note('new', { createdAt: '2026-12-28T03:00:00.000Z' }), note('old', { createdAt: '2026-12-28T02:59:59.999Z' })));
    expect(texts()).toEqual([['Title new', 'Reminder']]);
  });

  it('opens the place of the note that was clicked, once', () => {
    const { reminders, popups, opened } = setup();
    reminders.show(list(note('a'), note('b', { path: '/habits' })));
    popups.find(({ texts }) => texts[0] === 'Title b')!.press();
    expect(opened).toEqual([{ id: 'b', path: '/habits' }]);
  });

  it('shows up to three notes that come together one by one, the oldest first', () => {
    const { reminders, texts } = setup();
    reminders.show(list(note('c'), note('b'), note('a')));
    expect(texts().map(([title]) => title)).toEqual(['Title a', 'Title b', 'Title c']);
  });

  it('puts more than three into one pop-up that opens the list of notifications', () => {
    const { reminders, popups, opened, texts } = setup();
    const many = list(note('d'), note('c'), note('b'), note('a'));
    reminders.show(many);
    reminders.show(many);
    expect(texts()).toEqual([['Reminders', 'Title a · Title b · Title c · Title d']]);
    popups[0]!.press();
    expect(opened).toEqual([{ id: null, path: '/notifications' }]);
  });

  it('names a few of very many, so that Windows does not refuse the pop-up for its length', () => {
    const { reminders, texts } = setup();
    reminders.show(list(...Array.from({ length: 50 }, (_, i) => note(String(50 - i)))));
    expect(texts()).toEqual([['Reminders', 'Title 1 · Title 2 · Title 3 · Title 4 · Title 5 · …']]);
  });

  it.each([
    ['nothing', undefined],
    ['no list', { heading: 'Reminders', notes: 'a' }],
    ['notes without text', list(null, 'a', {}, note('a', { title: 5 }), note('b', { path: undefined }), note('c', { createdAt: 'soon' }))],
  ])('ignores %s', (_name, payload) => {
    const { reminders, popups } = setup();
    reminders.show(payload);
    expect(popups).toEqual([]);
  });

  it('says why when Windows refuses a pop-up', () => {
    const { reminders, popups, refused } = setup();
    reminders.show(list(note('a')));
    expect(refused).not.toHaveBeenCalled();
    popups[0]!.emit('failed', {}, 'Notifications are turned off');
    expect(refused.mock.calls).toEqual([['Notifications are turned off']]);
  });

  // Windows throws a pop-up away when no entry in the Start menu carries its id. The installer writes that entry.
  it('uses the id that the installer gives to the program', () => {
    const installer = readFileSync(path.join(__dirname, '..', 'electron-builder.yml'), 'utf8');
    expect(/^appId: *(\S+)/m.exec(installer)?.[1]).toBe(APP_ID);
  });

  it('takes every pop-up away when the program ends', () => {
    const { reminders, popups } = setup();
    reminders.show(list(note('a'), note('b')));
    reminders.closeAll();
    expect(popups.map((popup) => popup.visible)).toEqual([false, false]);
  });
});

describe('popupsAllowed', () => {
  const FOR_ALL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications\\ToastEnabled';
  const FOR_MY_DAY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\app.myday.desktop\\Enabled';
  /** What the Windows tool `reg query` answers. */
  const registry = (values: Record<string, number>) => async (key: string, name: string) => {
    const value = values[`${key}\\${name}`];
    if (value === undefined) throw new Error('The system was unable to find the specified registry key or value.');
    return `\r\n${key}\r\n    ${name}    REG_DWORD    0x${value}\r\n\r\n`;
  };

  it.each([
    ['yes, when nobody ever touched the switches', {}, true],
    ['yes, when both are on', { [FOR_ALL]: 1, [FOR_MY_DAY]: 1 }, true],
    ['no, when they are off for every program', { [FOR_ALL]: 0 }, false],
    ['no, when they are off for My Day alone', { [FOR_ALL]: 1, [FOR_MY_DAY]: 0 }, false],
  ])('says %s', async (_name, values, allowed) => {
    expect(await popupsAllowed(registry(values))).toBe(allowed);
  });
});
