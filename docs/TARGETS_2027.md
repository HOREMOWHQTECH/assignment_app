# HOREMOW 2027 assignment targets

The assignment begins after the December 2026 General conference.
**Targets derive from 1 January 2027** (prayer days, fasting/souls
derivation). **Counting is different: what a user has actually logged
counts** toward every applicable conference it precedes — including
entries logged before 1 January 2027 (2 messages logged in December
2026 = General 2/100, Ministers/Youth 2/60, never 0). Every
conference milestone must be met **before that conference starts** —
only future-dated entries and entries on/after a conference start do
not count toward that conference. Targets are Admin-configurable (Admin → "2027 assignment
targets", stored in the `targets-2027` Setting); the values below are
the seeded defaults. Seeding is insert-only (`$setOnInsert`): deploys
and re-seeds never overwrite Admin-customised values, and the defaults
apply even before any seed runs (config merge on read).

## Conferences and prayer

Daily prayer: **members 1h/day, leaders 1.5h/day** (leader/overseer/
admin). Conference prayer target = daily rate × days from 2027-01-01
through the day before the conference start, inclusive — not a
calendar year.

| Conference | Dates | Days | Member | Leader |
|---|---|---:|---:|---:|
| Women | 2027-04-06 – 04-09 | 95 | 95h | 142.5h |
| Ministers | 2027-07-20 – 07-23 | 200 | 200h | 300h |
| Youth | 2027-08-31 – 09-03 | 242 | 242h | 363h |
| General | 2027-12-14 – 12-17 | 347 | 347h | 520.5h |

**Arrears allowed, never advance:** past prayer days may be logged
late; future-dated prayer is rejected by the server
(`POST /prayer/sessions` → 400). Extra prayer on one day is recorded
(`rawHoursPrayed`) but credited only up to the daily rate, so a strong
day does not bank over a missed day.

Gender rule: a man never receives the Women conference (dashboard,
goals, messages summary, config); a woman does. Admins see all four.

## Milestones before each conference

| | Women | Ministers | Youth | General |
|---|---|---|---|---|
| Books | 3, incl. *Understanding Witchcrafts…* + *Instructions to Women…* | 6 | 6 | all (adults 9 / youth 10) |
| Bible | Proverbs–Song of Solomon (51 ch) | Proverbs–Isaiah (117 ch) | Proverbs–Isaiah (117 ch) | Proverbs–Ezekiel (222 ch) |
| Messages | 30 | 60 | 60 | 100 |
| Fasting | 6 | 13 | 16 | 23 |
| Souls | 0 due | 1 | 1 | 2 |

- **Books.** Adults read the 9-title list, youth the 10-title list
  (full lists in `backend/constants/targets2027.js`, Admin-editable).
  Youth = the existing `user.event === 'youth'` marker; everyone else
  follows the adults list. The same 3/6/6 counts apply to the youth
  list; required-before-Women titles apply only where they appear in
  the user's own list. A book counts when a completed library book's
  title matches the required title (normalized exact, or a
  substantial word-boundary prefix for subtitles/dropped trailing
  clauses; short generic titles never match, and each completed
  book satisfies at most one required title). The Women 3 only
  reaches 3/3 when the required-before-Women titles are among
  them. This 2027 required list (adults 9 / youth 10) is separate
  from the whole-library count on the Books page (all Admin DB
  books, completed/total/%), which marking Done/unmarking and
  reading to 100% move immediately.
  Books/Bible progress has no per-item completion date, so current
  completed progress counts as-is.
- **Bible.** Proverbs–Ezekiel for everyone (7 books, 222 chapters:
  Proverbs 31, Ecclesiastes 12, Song of Solomon 8, Isaiah 66,
  Jeremiah 52, Lamentations 5, Ezekiel 48 — listed with real chapter
  counts on the Bible page, each book markable completed/unmarked in
  one tap, chapters individually cyclable). **Leaders also read the
  commentary** alongside, tracked as separate commentary progress over
  the same ranges (never mirrored from Bible chapters, not part of
  the six-component overall). Bible percent counts in every
  conference percent and the dashboard hero overall.
- **Messages.** 100/year, milestones above; a logged message counts
  toward every applicable conference whose start it precedes,
  whenever it was logged (before 2027 included). The same
  logged-counts rule applies to prayer (per-day credit cap still
  applies), fasting and souls; books/Bible progress counts as-is.
- **Fasting.** Twice a month, derived per conference period:
  `target = Σ over calendar months in [2027-01-01, conference start)
  of (2 for a full month, else round(2 × segmentDays / daysInMonth))`.
  Admin may override any conference with a fixed number.
- **Souls.** 2 abiding/year, 1 per 6 months: none due before Women,
  1 before Ministers/Youth, both complete before General (explicit
  default 2, since General starts 14 Dec, not 31 Dec). All logged
  souls before the conference start count; those tagged `standing` are also reported
  as `abiding`.
- **Cannot read:** listen to the audio books and audio Bible at least
  **3 times** (note + repeat count are Admin-configurable and served
  to clients in `assignment2027.audio`).

## API contract (mobile parity)

Same backend for web and mobile; mobile renders these shapes, it does
not recompute targets.

- `GET /api/dashboard?event=<key>` and `GET /api/goals?event=<key>`:
  - `conferences[]`: `{ key, label, role, audience, percent,
    completed, startDate, endDate, phase, prayer: { hoursPrayed,
    rawHoursPrayed, targetHours, hoursLeft, percent, dailyMinutes,
    days }, components[] }` — visible conferences only (no Women for
    men). `percent` is the equal-weighted mean of the six capped component
  percents (prayer/fasting/books/messages/Bible/souls; untargeted
  excluded). The dashboard hero applies the same formula to the
  General full-period components (overall assignment performance).
  - `components[]`: `{ key: prayers|fasting|books|messages|bible|souls,
    label, logged, target, remaining, percent, unit, … }`. Prayers add
    `hoursPrayed/hoursLeft/targetHours/dailyMinutes/days`; books add
    `requiredTitles/missingRequired/listTotal/audioNote/listenRepeats`;
    bible adds `rangeLabel/from/to/commentaryForLeaders/
    commentaryNote/audioNote/listenRepeats`; souls add `abiding`.
  - `assignments[]` for the selected conference: Prayer, Fasting,
    Books, Messages, Bible Reading, Commentary (leaders), Soul Winning
    — `{ key, label, path, logged, target, remaining, unit, percent,
    statusText, lastLoggedAt }`.
  - `assignment2027`: `{ periodStart, dailyMinutes, prayerRole,
    audience, fastingPerMonth, soulsPerYear, soulPeriodMonths,
    commentaryForLeaders, commentaryNote, audio: { listenRepeats,
    note }, requiredBooks[], requiredBeforeWomen[] }`. `/goals` also
    includes `assignment2027.config` (full Admin config, Women
    stripped when not visible).
- `GET /api/reports/summary`: same `conferences`, `assignments`,
  `assignment2027`, plus `categories[]` (Bible/Books/Messages/Souls/
  Prayer/Fasting vs the General milestone, with per-conference rows).
- `GET/POST/DELETE /api/messages`: `summary.conferences[]` targets are
  the 2027 milestones (30/60/60/100); `logged` counts messages in
  `[2027-01-01, conference start)`.
- `POST /api/prayer/sessions { seconds|minutes, events, date? }`:
  future `date` → 400 "Prayer cannot be logged in advance…"; past
  dates (arrears) accepted.
- Admin: `GET/PUT /api/admin/targets-2027` — full config object
  (dates `YYYY-MM-DD`, Bible book names validated, `null`
  fasting/souls/books = derived/whole list, book lists are title
  arrays). Legacy config keys (`benchmarks`, `soul-targets`,
  `prayer-targets`, `fasting-targets`, `event-targets`) remain stored
  for old clients but no longer drive KPI.

## Deploy / seed

No manual seed is required: defaults merge on read, and
`AUTO_SEED=true` (or `npm --prefix backend run seed`) insert-only
creates the `targets-2027` doc if missing. Canonical Bible books are served from backend constants (not seeded
or deleted); Admin custom Bible books are preserved. After deploy, an Admin can review/edit everything under
Admin → "2027 assignment targets"; edits survive future deploys.
