# My Day: Stage 2 missing features and estimates

- **Date:** 2026-12-24
- **Compared:** section 5 of the work order against commit `d7c8133` (database schema, API, web screens)
- **Status:** proposal. No product code was changed. Nothing here is built until the owner approves it.

**About the estimates.** They are Claude's working time, including tests and a browser check. They are rough and do not include owner review or native-speaker translation review.

| Group | Items | Estimate |
|---|---|---|
| A. Bugs found while checking | 7 | 40 min |
| B. Core gaps, no database change | 7 | 60 min |
| C. Other features, no database change | 17 | 190 min |
| D. Features that need a database change | 3, plus the migration | 55 min |
| E. Final check: every screen, both themes, three languages | | 30 min |
| **Total** | | **about 6 hours** |

## A. Bugs found while checking

| ID | Problem | Evidence | Estimate |
|---|---|---|---|
| A1 | The project status filter does nothing. The screen sends `status`, but the API ignores it. | `projects.controller.ts`, `list` reads only `page` and `pageSize` | 5 min |
| A2 | On the desktop app, search is case-sensitive for Russian: "молоко" does not find "Молоко". The API's notes-list search also uses a PostgreSQL-only option, which must be fixed before B6. | SQLite `LIKE` test: Latin matches, Cyrillic does not. `notes.service.ts:31` | 10 min |
| A3 | Russian text is not shown in Inter. Only the Latin font files are loaded, so Cyrillic uses a system font. | `layout.tsx:10-21` | 5 min |
| A4 | The planner shows 0% complete on its default "Active" filter, because completed tasks are excluded. It also counts only the first 24 tasks. | `plans/page.tsx`, `progress` | 5 min |
| A5 | Weekday letters (S M T W T F S) and the eight starter habits are always in English. | `habits-page.tsx:17`, `habit-drawer.tsx:18`, `starter-prompt.tsx:13` | 5 min |
| A6 | Some counts have no plural forms, for example "1 планов" and "1 tasks completed". | `plans.countsLine`, `analytics.bestDay` | 5 min |
| A7 | Today's tracked time leaves out a timer that started before midnight. | `dashboard.tsx`, `todayMs` | 5 min |

A1, A2 and A4 to A7 were confirmed by reading the code or with a direct test, not by reproducing them in the running app. A3 was confirmed from the font files.

## B. Core gaps, no database change

These block normal use. The database and most of the API already support them.

| ID | Screen | Missing | Estimate |
|---|---|---|---|
| B1 | Tasks | Assign a task to a project, and add tags. Without this, project progress cannot change from the app. | 5 min |
| B2 | Projects | Edit a project. Name, status and deadline cannot be changed after creation. | 10 min |
| B3 | Projects | A project page with its tasks and overview. | 10 min |
| B4 | Notes | Edit a note. Notes can only be created and deleted. | 5 min |
| B5 | Calendar | Edit an event (one occurrence or the whole series), and open or delete events from the month and week views. Only the agenda has delete. | 15 min |
| B6 | Notes | Search on the Notes screen, and access to notes beyond the first 50. | 5 min |
| B7 | All | Undo for deletions. Single calendar events are deleted at once, with no confirmation. | 10 min |

## C. Other features, no database change

| ID | Screen | Missing | Estimate |
|---|---|---|---|
| C1 | Tasks | Subtasks. The API supports them; the screen does not. | 10 min |
| C2 | Tasks | Repeating tasks. Database fields exist; the API and screen do not use them. | 15 min |
| C3 | Tasks | Sorting. | 5 min |
| C4 | Tasks | Bulk actions: complete, delete, change priority or project. | 10 min |
| C5 | Calendar | Day view. | 10 min |
| C6 | Calendar | Warning when events overlap. | 5 min |
| C7 | Calendar | Edit "this and following" occurrences. | 15 min |
| C8 | Notes | Autosave and drafts that survive a crash or forced close. | 10 min |
| C9 | Time tracking | Its own screen: full history, totals by day and project (through the task), manual entry, edit and delete. Today there are only the 8 latest entries on the dashboard. | 20 min |
| C10 | Dashboard | Today's priorities, project progress, and quick actions that open a form instead of only changing screen. | 10 min |
| C11 | Analytics | Time by project, habit trend and project trend. | 15 min |
| C12 | Settings | "System" theme choice that follows Windows. | 5 min |
| C13 | Design | The Cream and Midnight colors from the work order, and Manrope headings. | 15 min |
| C14 | Onboarding | Welcome, language, theme, account and short introduction. Skippable, and not shown to existing users. | 15 min |
| C15 | Settings | Keyboard shortcuts list and an About section. | 5 min |
| C16 | AI | Note summary button (the API exists), an AI daily summary (today it is a fixed template), planning from real tasks, and a clear view of what is sent to which provider. | 20 min |
| C17 | Search | Ctrl+K results open the screen, not the selected task, project, event or note. Best done after B3 to B5. | 5 min |

C13: all text, border and button pairs in the requested palette meet WCAG AA on all four surfaces (lowest text ratio 4.84, lowest border ratio 3.14).

## D. Features that need a database change

| ID | Screen | Missing | Estimate |
|---|---|---|---|
| D1 | Notes | Pin and archive. | 10 min |
| D2 | Tasks | Manual order by drag and drop, with a keyboard alternative. | 15 min |
| D3 | Settings | Notification choices by type. Today there is only push on or off. | 15 min |
| D4 | | One shared migration for D1 to D3: backup, restore test, and a trial on a copy of real-shaped data. | 15 min |

**Conflict with the Rust port.** `rust/MAP.md` says the database schema stays unchanged. Group D breaks that rule, and its new fields would make some recorded API cases out of date. API changes in groups A, B and C can also make recordings out of date. The affected API modules (waves 5 to 9) are still marked open, so changing them now is cheaper than after they are ported.

## Already working

- **Dashboard:** greeting, overdue tasks, today's events, timeline, habits.
- **Tasks:** create, edit, priority, due date, search, status and priority filters.
- **Calendar:** month, week and agenda views, drag to move with a keyboard alternative, skip or move one occurrence, time zones and daylight saving (tested).
- **Habits:** daily check-in, streaks, monthly history, weekly and monthly progress. Only A5 is open.
- **Time tracking:** start and stop. The start time is stored in the database, so the timer survives sleep and restart.
- **Analytics:** real data only, with empty states.
- **AI:** off until configured, asks for confirmation before creating anything, treats the user's message as untrusted.
- **Settings:** language, security, account, backup, restore and import, AI provider, privacy.
- **Languages:** all 704 texts exist in Russian, English and Uzbek (Latin script).

## Decisions needed from the owner

1. **Scope.** Which groups to build. Recommended order: A, B, C, then D.
2. **Database change.** Whether group D may change the schema while the Rust port is in progress.
3. **Themes.** The app has 5 themes and 6 accent colors. The work order describes one light and one dark theme. Recommended: apply the new colors to Cream and Midnight, and keep the other three.
4. **Planner.** The work order treats Calendar and Planner as one item, but the Planner screen is a chart of task tiles. Recommended: keep it and fix A4.
