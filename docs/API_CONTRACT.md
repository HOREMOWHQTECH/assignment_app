# API contract (web + mobile)

Base: `/api`. Auth: `Authorization: Bearer <token>` on every endpoint except
register/login/forgot/reset/google. Errors are always `{ "message": string }`
with a 4xx/5xx status. Tokens are short-lived (default 1d, max 7d);
`POST /auth/refresh` with a still-valid token rotates it (old token revoked)
and returns `{ token, user }`. Password/email/role changes revoke all other
tokens immediately (server-side token version + DB role recheck per request).
Passwords are at least 8 characters.

## Dashboard — `GET /dashboard?event=general|women|ministries|youth`

Real data only; nothing is mocked or defaulted to a sample value.

- `user`: profile incl. `role` (display label; empty for members — the
  name subtitle is just chapter/zone), `roleKey`, real `gender`,
  `chapter`, `zone`.
- `streak`: consecutive UTC days with a log entry, ending today/yesterday.
- `filters.events`: conferences this user may select. **Women is only
  offered to female users (and admins)** — a man requesting `event=women`
  gets 403. General is labelled "December (General)".
- `conferences[]`: every visible conference (Women/Ministers/Youth/General
  as applicable; a man never receives Women). KPI is the **2027
  assignment engine** (docs/TARGETS_2027.md): `components[]` =
  `prayers` (daily rate member 60 / leader 90 min × days from
  2027-01-01 to the day before the conference; credited per-day capped;
  adds `hoursPrayed`/`hoursLeft`/`targetHours`/`percent`), `fasting`,
  `books`, `messages`, `bible`, `souls` milestones met before the
  conference starts. `percent` is the equal-weighted mean of capped component percents;
  `conferences[].prayer` mirrors the prayer hours for sleek cards.
  `assignment2027` carries periodStart/dailyMinutes/audio note/book
  lists. Targets are Admin-editable via `GET/PUT /admin/targets-2027`;
  legacy target keys no longer drive KPI.
- `goal.percent` (hero overall): equal-weighted mean of the six capped
  2027 component percents (prayer/fasting/books/messages/Bible/souls,
  each capped at 100, untargeted components excluded) for the General
  full-period milestones — overall assignment performance, not an
  average of conference percents and independent of the selected
  filter. Each conference `percent` uses the same formula on its own
  milestones. `null` when no component has a target.
  `goal.belowGoal` is true only when percent is non-null and < 50.
  `goal.message` is "Goal score below 50%" only when percent < 50,
  otherwise `""` (no goal line).
- `assignments[]` for the selected conference, in display order:
  Prayer, Fasting, Books, Messages, Bible Reading, Commentary
  (leaders only), Soul Winning — all vs that conference's 2027
  milestone. Dashboard rows are a percentage summary only: each has
  `logged`, `target`, `remaining`, `percent` (null if no target),
  `statusText` ("Not logged", then the capped percent like "50%"),
  `path` (where to log it) and `lastLoggedAt`. Counts/targets/left
  are shown on the respective detail pages (Prayer/Fasting, Books,
  Messages, Bible, Soul), each with per-conference KPI cards
  (completed/target, bar, left, %). The cannot-read audio note is
  shown on the Books and Bible pages, not the dashboard.
- `report`: full report (same object as `GET /reports/summary`, plus
  `conferences`, `heroPercent`, `assignments`). Category `percent` is
  null when that category has no target; `overall` averages only scored
  categories and is null when none are scored.

TypeScript shapes: `frontend/src/api/types.d.ts`. Mobile should mirror
them and render null percents as a dash.

## Bible — `GET /bible/books`, `GET/POST /bible/progress`

- `GET /bible/books` → `{ books, assignment }`. `books` is the
  canonical 66 books with real chapter counts (served from backend
  constants, never seeded/deleted) merged with Admin custom books.
  `assignment` is the Admin `targets-2027` Bible range (default
  **Proverbs–Ezekiel, 222 chapters**: Proverbs 31, Ecclesiastes 12,
  Song of Solomon 8, Isaiah 66, Jeremiah 52, Lamentations 5, Ezekiel
  48) with `books[]` (`done/remaining/percent/complete` per book),
  `logged/target/remaining/percent`, and `milestones[]` per visible
  conference (Women Proverbs–Song of Solomon 51, Ministers/Youth
  Proverbs–Isaiah 117, General Proverbs–Ezekiel 222 by default; a man
  never receives Women). Leaders also get `commentary` (separate
  progress over the same ranges) + `commentaryNote`; everyone gets
  the cannot-read `audio` note.
- `GET /bible/progress` → `{ progress, commentaryProgress, recent,
  assignment }` (progress maps book → chapter → `done|progress`).
- `POST /bible/progress` (alias `/bible/progress/book`, `/bible/log`):
  chapter `{ book, chapter, status: done|progress|'' }`, or shortcut
  `{ book, completed: true|false }` marking the whole book completed
  (all chapters done) / unmarking it (all its chapters cleared).
  `scope: 'commentary'` writes leaders' separate commentary progress
  (403 for non-leaders); default `scope: 'bible'`. Persisted per user;
  the response returns fresh progress + assignment milestones. Bible
  percent is one of the six equal-weighted components in every
  conference percent and the dashboard hero overall, so marking
  chapters/books moves both.

## Audiences (books & commentaries)

Books: every Book document is listed and readable by every signed-in
user, whatever its `audiences` — audiences only drive the tab filter.
Commentaries stay audience-enforced: visible only if one of its
`audiences` is eligible for the user (`general` = everyone, `women` =
female, `ministries` = leader/overseer, `youth` = users whose primary
event is youth; admins see all), ineligible ones 404 and are excluded
from lists/search. Legacy items with no audiences count as `general`.

## Offline submissions — `POST /overseer/offline-submissions`

Send `Idempotency-Key: offline-<memberId>-<month>` (web does). The server
claims the (overseer, member, month) row before applying anything; a
retry with the same key after completion replays the stored result, and a
retry after a mid-apply failure resumes with dedupe checks instead of
duplicating messages/souls/prayer/fasting.

## Roles

Registering or profile-editing as Leader/Overseer only records a request
(`leaderRequested`/`overseerRequested`); the account stays a member until
an admin grants the role via `PATCH /admin/users/:id/role`.

## Messages — `GET/POST/DELETE /messages`

`GET` returns `{ entries, summary }`, entries newest first.
`summary = { totalLogged, conferences: [{ key, label, logged, target,
remaining, percent }] }` for conferences applicable to the user (Women
only female/admin). Targets are the 2027 milestones (30/60/60/100);
`logged` counts every logged message before that conference starts
(logged before 2027 counts too — 2 logged in Dec 2026 = General
2/100 2%, Ministers/Youth 2/60; future-dated does not count).
`POST { title, speaker }` — the server assigns audiences itself: **a
logged message counts toward ALL applicable conferences**, whatever tags
the client sends, so each card's `logged` is the same total. Report and
dashboard commentary counts use the same rule. `POST`/`DELETE` return the
fresh summary.

## Books — `GET /books?search=&audience=`

Title/author search and audience tab filter over ALL books in the admin
DB (no eligibility, no limit). Returns `{ books, summary, tabs }`:
`summary = { completed, total, remaining, percent }` over every book
(distinct ids, not the filtered view; separate from the 2027
required-books KPI),
`tabs` = All + General/Women/Ministers/Youth for everyone; the General
tab includes books with missing/empty audiences, which serialize as
`['general']`. Reading/progress use `/books/:id`, `/books/:id/file`,
`/books/:id/pages`, `/books/:id/content`, `/books/:id/cover`,
`/books/:id/progress`, `/books/:id/complete` — no audience block.

## Goals (web + mobile parity)

`GET /api/goals?event=general` returns `{ event, visibleConferences,
hero: {percent|null, belowGoal, message}, streak, conferences,
assignments, assignment2027: {…summary, config}, targets: {messages,
souls, fasting, prayerDaily, conferences} }`. `assignment2027.config`
and legacy target maps only contain conferences visible to the user
(no Women row for a man). See docs/TARGETS_2027.md for shapes.

## Offline replay idempotency

Create endpoints `POST /messages`, `/souls`, `/prayer/sessions`,
`/fasting/entries`, `/logs` and set-state logging writes
`POST /bible/progress`, `POST /books/:id/complete`,
`PATCH /books/:id/progress` accept an `Idempotency-Key` header (stable
per queued mutation). A completed key replays its original response
instead of creating a duplicate / re-applying; records expire after
30 days. Web and mobile offline queues both send this header on
replay. Web logging is optimistic: UI/KPI/dashboard update instantly,
roll back with an error toast on failure, and queue offline under
that same key (deleting a still-queued entry drops it from the queue).

## Prayer — `POST /prayer/sessions`

`{ seconds|minutes, events, date? }`. Arrears allowed, never advance:
a future `date` is rejected 400; past dates are accepted and logged
prayer counts toward each conference it precedes (before 2027
included; targets still derive from 2027-01-01). The same
logged-counts rule applies to fasting and souls.
