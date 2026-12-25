# Deployment

## Verify before pushing (clean installs from lockfiles)

```sh
npm --prefix backend ci
npm --prefix frontend ci
npm test          # backend + frontend node:test suites
npm run build     # frontend production build
```

Root `package.json` has no install hooks; `npm ci` at the root only
validates the (dependency-free) root lockfile. Backend and frontend each
own their lockfile — commit it with any dependency change.

CI: `.github/workflows/ci.yml` runs the same steps on push/PR. If the
workflow file cannot be pushed through your tooling, paste its contents
into that path in the GitHub UI — the commands above are the source of
truth either way.

## Backend (Render or similar)

- Start: `node backend/server.js` (or `npm start` at root). Node >= 20.
- Required production env (server refuses to boot without them):
  - `MONGODB_URI`
  - `JWT_SECRET` — long random, 32+ chars. Rotating it signs everyone out.
  - `CLIENT_ORIGIN` — exact https origins, comma-separated, no `*`.
  - `NODE_ENV=production`
- Recommended: `JWT_EXPIRES_IN=1d` (max 7d), `AUTO_SEED=false` (default;
  only enable deliberately), `MAX_UPLOAD_MB=25` (capped at 50),
  `GOOGLE_CLIENT_ID`, Resend + VAPID/Firebase vars as in
  `backend/.env.example`.
- Create/promote an admin (no default credential exists):
  `ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='<8+ chars>' npm --prefix backend run create-admin`
  If an admin was ever created with a known/default password, change it
  (this also revokes its sessions).

## Frontend (Vercel or similar)

- Build: `npm --prefix frontend run build`, output `frontend/dist`.
- `VITE_API_BASE_URL` must be the https API base (…/api). The client
  refuses a plain-http API from an https page.
- Deep links need the SPA rewrite in `frontend/vercel.json`.
- The service worker cache is versioned per build; logout clears caches
  and unregisters web push on that device.

## After deploy

Pushed ≠ deployed ≠ device-verified. Check the live dashboard on a phone
(menu, conference selector, streak, theme, hero ring, conference cards,
assignments, bottom nav Home/Books/mic/Messages/Settings) signed in as a
man (no Women card/option) and as a woman (Women present), and confirm a
conference with no admin target shows "—" rather than 0%.
