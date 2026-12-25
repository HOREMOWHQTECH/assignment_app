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
  as applicable; a man never receives Women). KPI `percent` averages the
  capped component percents that have an Admin target, across ALL target
  sources in `components[]`: `prayers` (`event-targets` minutes for the
  user's role, falling back to the other role when theirs is 0; sessions
  in the conference period), `messages` (`benchmarks`; all messages in
  the period), `souls` (`soul-targets`; souls tagged to the conference in
  the period, untagged = General), `fasting` (`fasting-targets`; tagged
  fasts in the period, else the current month). `logged`/`target`/
  `remaining` are the component sums. Legacy Admin saves are normalized
  on read (ministers/minister→ministries, woman→women, numeric strings,
  event entry number/`{target|value|goal|minutes|prayerMinutes}`,
  leader/member, start/end aliases, legacy Setting keys). **No component
  target ⇒ `percent: null`** — clients render "—", never 0%.
- `goal.percent`: average of visible conference percents; `null` when
  none have a target. `goal.belowGoal` is true only when percent is
  non-null and < 50. `goal.message` is "Goal score below 50%"/"Goal score
  on track" when percent exists, and `""` when it does not (no goal line).
- `assignments[]` for the selected conference/period, in display order:
  Prayers (minutes vs conference target), Bible Reading (chapters done /
  total), Commentary (leaders only; messages logged vs `benchmarks`
  target), Soul Winning (vs `soul-targets`), Fasting (days vs
  `fasting-targets`), Book Reading (completed / all books in the admin DB).
  Each has `logged`, `target`, `percent` (null if no target),
  `statusText` ("Not logged" or "logged/target unit"), `path` (where to
  log it) and `lastLoggedAt`.
- `report`: full report (same object as `GET /reports/summary`, plus
  `conferences`, `heroPercent`, `assignments`). Category `percent` is
  null when that category has no target; `overall` averages only scored
  categories and is null when none are scored.

TypeScript shapes: `frontend/src/api/types.d.ts`. Mobile should mirror
them and render null percents as a dash.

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
only female/admin). Targets are the admin `benchmarks` config.
`POST { title, speaker }` — the server assigns audiences itself: **a
logged message counts toward ALL applicable conferences**, whatever tags
the client sends, so each card's `logged` is the same total. Report and
dashboard commentary counts use the same rule. `POST`/`DELETE` return the
fresh summary.

## Books — `GET /books?search=&audience=`

Title/author search and audience tab filter over ALL books in the admin
DB (no eligibility, no limit). Returns `{ books, summary, tabs }`:
`summary = { completed, total }` over every book (not the filtered view),
`tabs` = All + General/Women/Ministers/Youth for everyone; the General
tab includes books with missing/empty audiences, which serialize as
`['general']`. Reading/progress use `/books/:id`, `/books/:id/file`,
`/books/:id/pages`, `/books/:id/content`, `/books/:id/cover`,
`/books/:id/progress`, `/books/:id/complete` — no audience block.

## Goals (web + mobile parity)

`GET /api/goals?event=general` returns `{ event, visibleConferences,
hero: {percent|null, belowGoal, message}, streak, conferences,
assignments, targets: {messages, souls, fasting, prayerDaily,
conferences} }`. Target maps only contain conferences visible to the
user (no Women row for a man). Conference percent is the KPI average
above; `null` = no Admin target on any component, render `—`, never
`0%`, and `hero.message` is `""` in that case.

## Offline replay idempotency

Create endpoints `POST /messages`, `/souls`, `/prayer/sessions`,
`/fasting/entries`, `/logs` accept an `Idempotency-Key` header (stable
per queued mutation). A completed key replays its original response
instead of creating a duplicate; records expire after 30 days. Web and
mobile offline queues both send this header on replay.
