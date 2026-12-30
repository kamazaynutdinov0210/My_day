# My Day design system

How My Day looks and moves, and which parts to build pages from. The approved preview is `proposal/my-day-redesign.html` in this folder; open it in a browser.

## Principles

1. **One day, one light.** A quiet landscape with a sun lies behind every page. The light rests on what matters now: the arc of the day on My Day, the ring on Focus, the picked menu item everywhere else. Panels catch that light on the edge that faces it.
2. **Black and yellow, or cream.** Midnight (dark) is black with yellow, Cream (light) is cream with honey. Neither uses green or white. Yellow means "this one": the main button, the picked item, progress.
3. **Desktop and phone are two designs.** They share colours, type and parts, not layouts. Desktop shows more side by side; the phone shows one thing at a time and keeps the main actions near the thumb.
4. **Movement explains.** Things move because something changed: a row travels to its new place, a number rolls, a light glides to the picked item. Only the background moves by itself, and a switch in Settings stops it.
5. **True numbers only.** Every figure comes from the person's own data. An empty page says what to do next.

## Themes, accents and stored choices

Five themes (`midnight`, `cream`, `graphite`, `mist`, `porcelain`) and six optional accents (`sage`, `lavender`, `ocean`, `terracotta`, `amber`, `rose`). They are independent. Without a saved theme the app follows the system: dark opens Midnight, light opens Cream.

| Stored in `localStorage` | Values | Set on `<html>` as |
|---|---|---|
| `my-day:theme` | one of the five themes | `data-theme` |
| `my-day:accent` | one of the six accents, or absent for the colour of the theme | `data-accent` |
| `my-day:scene` | `still` when the moving background is off, otherwise absent | `data-scene` |
| `my-day:tabs` | the pages open in the desktop top bar | |
| `my-day:calendar-view` | the last calendar view | |
| `my-day:focus` | the open focus session: its start, task, note and length | |

A small script in `apps/web/src/app/layout.tsx` applies the first three before the first paint. `apps/web/src/stores/ui.ts` owns them afterwards. The loading window of the desktop app (`SPLASH_HTML` in `apps/desktop/src/main.ts`) repeats the colours of Cream and Midnight, because it is shown before the web app exists.

## Colour tokens

The values live only in `apps/web/src/app/globals.css`, as `R G B` channels; `apps/web/tailwind.config.ts` gives them class names. Do not write colour codes in components. Two exceptions exist: the browser's own bar (`themeColor` in `layout.tsx`) and the colours a person can pick for a habit.

| Family | Tokens | Use |
|---|---|---|
| Ground | `--bg`, `--sidebar`, `--card`, `--elevated`, `--input` | page, menu, panels, raised parts, fields |
| States | `--hover`, `--active`, `--selection`, `--track` | pointed at, strong tint, selected text, empty part of a bar or ring |
| Text | `--fg`, `--fg-2`, `--muted` | main text, second level, hints |
| Lines | `--line`, `--control` | hairlines; borders of fields and buttons (3:1 or more) |
| Accent | `--accent`, `--accent-2`, `--accent-strong` | fills and drawings; second fill; accent text, icons and focus rings |
| Main button | `--btn`, `--btn-fg` | the button and the text on it |
| Meaning, as text | `--success` (`good`), `--warning` (`warn`), `--danger` (`bad`), `--info`, `--priority` | words and icons |
| Meaning, as fill | `--tint-good`, `--tint-warn`, `--tint-bad`, `--tint-info`, `--tint-prio` | dots, bars, event blocks; never text. For a pale fill use `toneMix(tone)`: blue and violet are mixed into `--cool`, because in the cream of the cards blue turns green |
| Light and scene | `--pane`, `--pane-line`, `--hov`, `--rim`, `--lit`, `--glow`, `--sun`, `--edge`, `--mote`, `--dune-1` to `--dune-3` | see-through panels, the lights, the landscape |

- In Cream, `--accent` (honey) is a fill. Accent text and focus rings use the darker `--accent-strong`.
- Text on `--btn` is always `--btn-fg`. The main button gets brighter when pointed at, never see-through.
- A new accent needs `--accent`, `--accent-2`, `--accent-strong`, `--btn` and `--btn-fg`, and a darker `--accent-strong` for the light themes.

## Type

Inter 400, 500 and 600, delivered with the app: one file for Latin and one for Cyrillic per weight. Nothing is loaded from the network. `tabular-nums` stands only where figures change in place (`Roll`, the focus clock) or under each other (times of events, tables): set on everything it would also widen each hyphen by 40 %. The monospace stack is for codes and keys only.

| Text | Desktop | Phone |
|---|---|---|
| Page title (`pageTitleClass`) | 24 px, 600 | 26 px, 600 |
| Panel title (`CardTitle`) | 15 px, 600 | 17 px, 600 |
| Body | 13.5 to 14 px | 15 px |
| Heading inside a list | 12.5 px, 600, `--fg-2` | 13 px, 600, `--fg-2` |
| Fields | 13.5 px | 16 px, so that iOS does not zoom in |
| Timer on Focus | grows with its ring | grows with its ring |

## Shape and depth

- Radius: panels 20 px (24 px on phones), fields 12 px, buttons and chips fully round, dialogs 24 px, phone sheets 30 px at the top.
- Shadows come from the theme: `shadow-card` under panels, `shadow-pop` under menus, hints and messages, `shadow-dialog` under dialogs.
- Buttons: 38 px high on desktop, 34 px small, 44 px and 40 px on phones, 52 px for the main action of a sheet. Everything that can be touched is at least 40 px high on a phone.

## The scene

`components/scene.tsx` draws one sun, three slow dunes and dust. It is mounted once and never restarts; a new page only moves it. `lib/scene.ts` aims the sun at the first element with `data-sun` (`arc`, `on` or `dim`), or at the picked menu item, and tells every `.pane` where the light comes from. Text that lies on the scene without a panel uses `.on-scene`.

## Parts

Use these before making a new one.

From `@my-day/ui` (`packages/ui/src`): `Button` and `buttonClass`, `Card` (class `.pane`) with `CardHeader`, `CardTitle`, `CardDescription` and `cardLinkClass`, `Badge`, `toneFill`, `toneVar` and `toneMix`, `TaskCheckbox`, `Segmented`, `Switch`, `Ring`, `Progress`, `Input`, `Textarea`, `fieldClass`, `Dialog` (a sheet on the phone), `DropdownMenu` and `menuItemClass`, `Tooltip`, `Skeleton`, `StateMessage`, `useToast`.

From `apps/web/src/components`:

| Part | For |
|---|---|
| `page-head`, `add-button`, `search-field`, `chip-select` | the top of a page |
| `list-row`, `rows-skeleton` | lists of one kind of thing |
| `edit-dialog`, `field`, `form-actions` | forms; closing asks before typed text is lost. On the phone the main buttons stay in view while the form scrolls (class `sheet-foot`, also for a sheet with its own buttons) |
| `ask-dialog` | one question before something is removed |
| `tag-picker`, `roll` | tags; numbers that roll |
| `public-page` | pages without an account |

Frame: `sidebar`, `top-bar` and `tab-strip` on desktop, `dock` and `add-dialog` on the phone, `command-palette` (Ctrl K) on both. `components/nav.ts` is the only list of pages.

## Layout

- A page renders one root element and brings no page padding and no maximum width; `AppShell` does that (up to 1480 px).
- From 768 px: sidebar as a rail of icons and a top bar. From 1024 px: the full sidebar, which can be folded. From 1180 px: side panels.
- Below 768 px: no top bar. Each page brings its own title, and the bottom bar holds Today, Tasks, add, Calendar and More.
- An item opens in a dialog; on the phone the same dialog is a sheet that can be pulled down.
- Deleting shows a message with Undo for eight seconds; only then is it sent to the server.
- No page scrolls sideways at 360 px or more.

## Movement

`lib/motion.ts` moves everything. A page only says what things are:

| Attribute | Meaning |
|---|---|
| `data-flow` on a list, `data-row` on its children | rows travel to their new place; removed ones fade where they stood |
| `data-pick` (empty, `pill`, `solid`, `dock`, `row`) | a light glides to the picked child |
| `data-glide` | a softer light follows the pointer and the keyboard |
| `data-roll` | a number that rolls when it changes |
| `data-rise` | joins the wave in which a page arrives, together with `.pane` and `data-row` |
| `data-draw`, `data-tip`, `data-grow`, `data-wipe`, `data-orbit`, `data-pop` | drawn once on arrival: rings, bars, bands, the sun and the events on the arc |

- Durations: `--t-fast` 160 ms, `--t-base` 240 ms; larger movements 420 to 620 ms. Easing: `--ease` to arrive, `--ease-in` to leave, `--soft` for things with weight, `--spring` for small presses.
- Lists that move must not use `divide-y`, `space-y`, `first:` or `last:`: the light is an extra child. Lines between rows are `[&+&]:border-t`.
- With `prefers-reduced-motion` everything jumps to its final state, the background stands still and the dust is hidden.

## Accessibility

- Text has a contrast of 4.5:1 or more and borders of controls 3:1 or more, in all five themes with every accent. Light fills in the light themes can be paler than 3:1, so the number they stand for is always written next to them.
- Focus is a 2 px ring in `--accent-strong`. It is never removed and never hidden under the top or the bottom bar.
- Everything works with the keyboard, also moving events: Space picks an event up, the arrow keys move it, Space drops it, Escape puts it back.
- Colour is never the only sign: a chip has a dot and a word, a finished task a check and a line through it.
- Dialogs are native `<dialog>` elements, and an open one carries the messages, so they are never hidden behind it.

## Words

Every text exists in Russian, English and Uzbek in `apps/web/src/lib/i18n/messages.ts`; Russian defines the keys. Leave room: Russian and Uzbek are often a third longer than English. Use `lib/time.ts` for dates, because browsers do not know Uzbek month names.

## Before a page is done

- [ ] Looked at in 1440 and 390 px, in Midnight and Cream, and briefly in the other three themes
- [ ] Looked at in Russian and Uzbek: nothing cut off, no sideways scroll
- [ ] Loading, empty, error and "nothing found" states exist and say what to do
- [ ] Usable with the keyboard alone, focus always visible
- [ ] Still calm and complete with reduced motion
- [ ] No colour codes, no new font, nothing loaded from the network
