# Web ↔ Mobile parity matrix (25 Dec 2026)

Same backend, same data/logic. Bottom nav both: Home / Books / mic /
Messages / Settings. Women conference/audience only for female users
(admins see all) on both.

| Area | Web | Mobile | Backend |
|---|---|---|---|
| Dashboard (hero, conferences, assignments, streak, selector) | ✅ | ✅ | `GET /dashboard`, `GET /goals` |
| 2027 targets KPI (prayer hours/left/%, fasting/books/messages/Bible/souls milestones, gender rule) | ✅ | ⏳ render `conferences[].prayer` + `components[]` (docs/TARGETS_2027.md) | `targets-2027` config, lib/targets2027.js |
| Messages (log counts to all applicable conferences) | ✅ | ✅ | `GET/POST/DELETE /messages` + summary |
| Books (search, tabs, completed/read again, reader, highlights) | ✅ | ✅ | `/books*` audience-enforced |
| Bible study progress | ✅ | ✅ | `/bible/*` |
| Commentaries + search-in-PDF | ✅ | ✅ | `/commentaries*` |
| Prayer & fasting + conference goal cards | ✅ | ✅ | `/prayer/*`, `/fasting/*`, report conferences |
| Soul winning + targets | ✅ | ✅ | `/souls`, soul-targets config |
| Reports | ✅ | ✅ | `GET /reports/summary` |
| Settings (profile, theme, password, data export) | ✅ | ✅ | `/auth/*`, `/settings` |
| Offline queue + sync settings | ✅ | ✅ | Idempotency-Key on create endpoints |
| Voice assistant (mic) | ✅ | ✅ | `POST /voice/chat` allowlisted paths |
| Push notifications | Web push | Native push | `/push/*` |
| Admin (users/overseers, modules, uploads, all targets incl. conference goals) | ✅ | ✅ | `/admin/*` |
| Challenges | ✅ | ❌ screen missing | `/challenges/*` ready — mobile UI only |
| Overseer (members, offline paper submissions, scans) | ✅ | ❌ screen missing | `/overseer/*` ready — mobile UI only |
| Google sign-in | ✅ | ✅ | `/auth/google` |
| Responsive tablet/desktop layouts | ✅ | ✅ (sidebar ≥ wide) | — |

Backend-blocked: none. Remaining gaps are mobile screens for
Challenges and Overseer; their APIs already exist and are documented
in API_CONTRACT.md.

## Books download/open + audio contract (web fix, 26 Dec 2026)

Mobile must match this behaviour against the same backend; the web
implementation is the reference until mobile is verified on device.

- **Women rule is server-enforced.** `GET /books` returns every Admin
  DB book the user may see with no pagination limit, but Women books
  are removed for men and for users with no recorded female gender —
  from the list, search, tab counts, summary, progress, and every
  direct-id route (`/books/:id`, `/file`, `/pages`, `/content`,
  `/chapters`, `/cover`, progress, highlights), which answer 404.
  Female users and admins see Women. A book tagged all/everyone is
  for everybody. Clients also hide Women defensively (cached lists).
- **File endpoint.** `GET /books/:id/file` (and commentaries) serves
  `application/pdf` inline with a latin1-safe `Content-Disposition`
  (ASCII filename + RFC 5987 `filename*`, `.pdf` extension
  guaranteed), `Accept-Ranges: bytes`, single-range `206` +
  `Content-Range`, `416` only for a well-formed unsatisfiable range,
  invalid/multi-range ignored (whole file `200`), `ETag`/`If-Range`
  honoured. Auth is the Bearer header on every range request.
- **Opening, not just downloading.** A reader must bound parse +
  first-page time, fall back from range streaming to a whole-file
  download, validate `%PDF-` header and `%%EOF` before caching bytes,
  cache only bytes that opened successfully, evict on failure, and
  show Downloading % then Opening — never sit at 100%. Web uses the
  PDF.js legacy build + matching worker and self-hosted
  cmaps/standard_fonts/wasm/iccs under `/pdfjs/`; the service worker
  must never cache an HTML SPA fallback under a JS/WASM asset URL.
- **Audio accuracy.** Page text is extracted column-aware (left
  column down, then right), with real glyph widths for word spacing
  and hyphen-split words rejoined; cached page text carries
  `textVersion` and stale extractions are redone. Speech cleans page
  numbers/running titles, chunks at sentence/clause boundaries under
  ~160 chars without splitting abbreviations/decimals/verse numbers,
  speaks chunks sequentially in order (error skips one chunk), pauses
  by cancel-and-resume-chunk, starts inside the tap gesture (iOS),
  picks en-NG/en-GB/en-US voices once the async voice list loads, and
  always sets the utterance language. No readable text (scanned page
  with no text layer) is stated honestly — never invented.
