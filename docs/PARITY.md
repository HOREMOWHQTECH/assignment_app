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
