# Troubleshooting (Windows Desktop)

## "My Day could not start"

The startup error dialog shows the reason and your data folder. Common
causes and fixes:

- **Migration failed / database inaccessible.** Your existing database was
  not overwritten. Check via Settings-path rules: open
  `%LOCALAPPDATA%\MyDay\Data\backups\` and restore the latest backup
  (copy its `database\myday.db` over `database\myday.db` while My Day is
  closed), or reinstall My Day. Details are in
  `Data\logs\errors\desktop-errors.log` and `Data\logs\application\desktop.log`.
- **Port/bind or web-server failure.** Another process may be interfering
  with loopback ports. Restart My Day; ports are chosen fresh each launch.
  Check `desktop.log` for the failing child (`label=api|web|reminders-worker`).

## I forgot my local password

Desktop accounts are stored only in the local database. There is no password
reset e-mail in offline mode. Options: restore a backup taken *before* the
change if applicable, or create a new local account (data of the old account
remains in the database). TOTP, if enabled, is verified locally too.

## Where is my data / how do I move it?

`%LOCALAPPDATA%\MyDay\Data` by default. Prefer the in-app route:
Settings → Data and backup → *Where your data is kept* → *Change* (copies +
verifies before switching). See `docs/DATA_DIRECTORY.md`.

## Backup restore says the file is invalid

The item must be a My Day backup folder containing
`database\myday.db` with a valid SQLite header. Regular `.zip` files are
not backup folders — extract first, then choose the extracted folder via
*Import a backup*.

## AI features say "provider could not be reached"

- Without a key this is expected for generated replies; local proposals
  still work. Add a key in Settings → Assistant provider and test the
  *Connection* there.
- Check the endpoint URL (must include the version path, e.g. `/v1`), model
  name, and that the key belongs to that provider.
- Local compatible servers (e.g. on `http://127.0.0.1:1234/v1`) work the
  same way; the server must be running when you test/use AI chat.

## Reminders didn't fire at the exact time

Reminders are processed while My Day is running; there is no background
service (see `docs/OFFLINE_MODE.md`). Times missed while the app was closed
are processed on next launch. Keep My Day open (it can stay minimized in
the taskbar... note: closing the window quits the app) for on-time delivery.

## A reminder is at the bell, but no pop-up came

- Windows can switch the pop-ups off. In My Day, **Settings → Notifications**
  says so and opens the right page of the Windows settings (System →
  Notifications). Notifications must be on there, and so must My Day in the
  list below. "Do not disturb" lets the reminders through, as long as "Show
  reminders, regardless of app used" is on under "Set priority notifications"
  on the same page.
- Without pop-ups the My Day button in the taskbar blinks when a reminder is
  due.
- Only the reminders of the person who is signed in appear.
- If Windows refused a pop-up, the reason is in
  `logs\errors\desktop-errors.log` inside the data folder.

## Uninstall removed the app but I want my data gone too

By design uninstall keeps `%LOCALAPPDATA%\MyDay\Data`. Delete that folder
manually (and `%LOCALAPPDATA%\MyDay\data-location.json` if you moved the
data folder) to erase everything.

## Still stuck?

1. Note the exact error text and time.
2. Open `%LOCALAPPDATA%\MyDay\Data\logs\` — `application\desktop.log` and
   `errors\desktop-errors.log` contain child-process output.
3. Try *Database check* in Settings → Data and backup.
4. As a last resort: back up the whole `Data` folder, reinstall My Day,
   then import the backup via Settings → Data and backup → *Import a backup*.
