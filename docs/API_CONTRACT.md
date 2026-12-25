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

- `user`: profile incl. `role` (display label), `roleKey`, real `gender`,
  `chapter`, `zone`.
- `streak`: consecutive UTC days with a log entry, ending today/yesterday.
- `filters.events`: conferences this user may select. **Women is only
  offered to female users (and admins)** — a man requesting `event=women`
  gets 403. General is labelled "December (General)".
- `conferences[]`: every visible conference (Women/Ministers/Youth/General
  as applicable). `percent = prayer minutes logged inside that
  conference's configured period / its required target`, where target and
  period come from the admin `event-targets` config (`leaders`/`members`
  minutes + `startDate`/`endDate`). **No target configured ⇒
  `percent: null`** — clients render "—", never 0%.
- `goal.percent`: hero aggregate over visible conferences that have a
  target (sum of capped logged / sum of targets); `null` when none do.
  `goal.belowGoal` is true only when percent is non-null and < 50
  ("Goal score below 50%").
- `assignments[]` for the selected conference/period, in display order:
  Prayers (minutes vs conference target), Bible Reading (chapters done /
  total), Commentary (leaders only; messages logged vs `benchmarks`
  target), Soul Winning (vs `soul-targets`), Fasting (days vs
  `fasting-targets`), Book Reading (completed / audience-eligible books).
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

A book/commentary is visible only if one of its `audiences` is eligible
for the user: `general` = everyone, `women` = female, `ministries` =
leader/overseer, `youth` = users whose primary event is youth; admins see
all. Legacy items with no audiences count as `general`. Ineligible items
return 404 on detail/file/pages/content/cover/progress/highlights and are
excluded from lists and commentary search.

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

Server-side title/author search (regex-escaped) and audience tab filter
over audience-eligible books only. Returns `{ books, summary, tabs }`:
`summary = { completed, total }` for the whole eligible library (not the
filtered view), `tabs` = All + applicable conferences (Women only
female/admin). Reading/progress use `/books/:id`, `/books/:id/file`,
`/books/:id/pages`, `/books/:id/content`, `/books/:id/cover`,
`/books/:id/progress`, `/books/:id/complete` — all audience-enforced.

## Goals (web + mobile parity)

`GET /api/goals?event=general` returns `{ event, visibleConferences,
hero: {percent|null, belowGoal, message}, streak, conferences,
assignments, targets: {messages, souls, fasting, prayerDaily,
conferences} }`. Target maps only contain conferences visible to the
user (no Women row for a man). Percent `null` = no target configured;
render `—`, never `0%`.

## Offline replay idempotency

Create endpoints `POST /messages`, `/souls`, `/prayer/sessions`,
`/fasting/entries`, `/logs` accept an `Idempotency-Key` header (stable
per queued mutation). A completed key replays its original response
instead of creating a duplicate; records expire after 30 days. Web and
mobile offline queues both send this header on replay.
