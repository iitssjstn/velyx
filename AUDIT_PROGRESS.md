# Audit progress

Audit of commit `45359b6` (main, 0.20.50), 17 December 2026. Read-only: no code was changed.
The findings are in `AUDIT_REPORT.md`.

**Status: not complete.** The security-relevant code was reviewed; large parts of the UI code, the Kotlin
modules, the migrations' SQL and the tests were only scanned or not reviewed. See "Remaining coverage".

## Directories inspected

Review depth: **Read** = read in full or the relevant functions in full; **Targeted** = specific
functions or concerns read; **Scan** = searched with patterns (raw HTML, `eval`, `exec`/`spawn`, shell,
secrets, token storage, route guards) without reading every line; **Not reviewed**.

| Directory / file | Tracked files | Depth | Notes |
|------------------|---------------|-------|-------|
| `backend/src/app.ts` | 1 | Read | Session resolution, cast tokens, CSP, CSRF, errors, static files |
| `backend/src/auth/` | | Read | `sessions.ts`, `password.ts`, `rate-limit.ts` |
| `backend/src/config.ts` | 1 | Read | Session secret, trust proxy, media roots, ports |
| `backend/src/routes/auth.ts`, `profiles.ts` | 2 | Read | Setup, sign-in, SSO, password, sessions, avatars, profiles, PIN |
| `backend/src/routes/media.ts` | 1 | Targeted | File access, cast/tv endpoints, image proxy |
| `backend/src/routes/music-connections.ts` | 1 | Targeted | Cover proxy |
| `backend/src/routes/*` (others) | ~25 | Scan | Every route checked for an access guard |
| `backend/src/services/access.ts`, `cast.ts`, `images.ts`, `paths.ts`, `backup.ts` | 5 | Read / Targeted | Library scope, playback JWT, image names, realpath, backup/restore |
| `backend/src/services/*` (others), `playback/`, `segments/` | ~90 | Scan | Subprocess calls (argument arrays, no shell), SQL string building |
| `backend/src/db/` | | Targeted | Foreign keys and indexes counted; `VACUUM INTO` escaping |
| `backend/drizzle/` | 91 | Targeted | Journal matches files (45 migrations); SQL not read |
| `backend/test/` | 101 | Run | 900 tests passed; not reviewed |
| `cloud/src/app.ts` | 1 | Read (lines ~200-1420) | Accounts, mail links, password reset, TV code, handoff, tickets, linking, invites, server auth, heartbeat, certificates, relay settings, members |
| `cloud/src/app.ts` (lines 1420-1767) | | Scan | CEO, downloads, pages, apt routes: guard scan only |
| `cloud/src/relay.ts` | 1 | Targeted | Response head handling, media path filter, navigation redirect, limits |
| `cloud/src/crypto.ts` | 1 | Read | Tokens, link codes, Argon2 |
| `cloud/src/*` (others: `ceo.ts`, `mail.ts`, `tmdb.ts`, `subtitles.ts`, `direct-certificate.ts`, `cloudflare-dns.ts`, `install.ts`, `billing.ts`, ...) | ~17 | Scan | Not read line by line |
| `cloud/web/cast/` | | Targeted | `receiver.js` HTML escaping, `overlay.js` subtitle CSS |
| `cloud/web/` (account pages, Control Center) | ~15 | Scan | Raw HTML pattern scan only |
| `cloud/drizzle/` | 43 | Targeted | Journal matches files (21 migrations) |
| `cloud/test/` | 28 | Run | 253 tests passed |
| `frontend/src/` | 374 | Scan | No `dangerouslySetInnerHTML`, no `eval`; not read line by line |
| `frontend/` config, `public/` | 14 | Targeted | `vite.config.ts` (dev server host) |
| `app/src/` | 266 | Targeted / Scan | Token storage (secure store), trailer WebView, deep-link scheme |
| `app/modules/` (Kotlin) | 13 | Not reviewed | |
| `app/plugins/`, `app/app.json` | 2 | Scan | |
| `.github/workflows/` | 7 | Read (triggers, permissions, pinning, inputs) | Job steps not all read |
| `.github/scripts/` | 1 | Not reviewed | `app-changed.sh` |
| `Dockerfile`, `.dockerignore`, `docker/` | 6 | Read | Entry point, user switch, health check |
| `docker-compose.build.yml` | 1 | Not reviewed | |
| `packaging/deb/` | 8 | Read: `vidalune.service`, `postinst`, `vidalune.env`; Scan: rest | |
| `packaging/apt/` | 2 | Not reviewed | |
| `packaging/windows/` | 7 | Scan | NSIS script and C# tray not read in full |
| `README.md`, `PLANNING.md`, `CLAUDE.md` | 3 | Targeted | `PLANNING.md` used for history and known decisions |
| `handoff.md`, `.claude/skills/`, `LICENSE`, `scripts/`, `eslint.config.js`, `tsconfig.base.json` | 6 | Not reviewed | |

## Files excluded and why

- `package-lock.json`, `app/package-lock.json`: not read; covered by `npm audit`.
- `app/assets/`, `frontend/public/` images and icons, `cloud/downloads/` placeholders, `data/.gitkeep`:
  binary or empty, no code.
- Test files: run, not reviewed (they are not shipped).

## Tests executed

All on this checkout, locally, with Node 22 and FFmpeg from the system:

| Suite | Result |
|-------|--------|
| Server (`backend`, vitest) | 97 files, 900 tests passed |
| Website (`frontend`, vitest) | 102 files, 569 tests passed |
| Account service (`cloud`, vitest) | 27 files, 253 tests passed |
| App (`app`, vitest) | 77 files, 572 tests passed |

No security tests were run against any running service, and nothing external was contacted.

## Tools executed

| Tool | Result |
|------|--------|
| `npm ci` (root and `app/`) | Installed |
| `npm run typecheck` (server, website, account service) | Passed |
| App typecheck | Passed |
| `npm run lint` (ESLint) | 0 errors, 4 warnings (known react-hooks warnings) |
| `npm audit` (root) | 8: 1 critical, 7 moderate (development tools) |
| `npm audit` (`app/`) | 11: 3 critical, 3 high, 5 moderate |
| `git grep` secret patterns, tracked `.env`/key files | Nothing found (two `vidalune.env` files with defaults only) |
| Route guard scan, subprocess scan, raw HTML scan | See `AUDIT_REPORT.md` section 5 |
| Not available here | `osv-scanner`, `gitleaks`, `semgrep`, Android SDK (Kotlin build), Docker |

## Outstanding tasks

1. Read the rest of `cloud/src` (`ceo.ts`, `mail.ts`, `tmdb.ts`, `subtitles.ts`, `direct-certificate.ts`,
   `cloudflare-dns.ts`, `install.ts`, `billing.ts`, `detection.ts`) and lines 1420-1767 of `cloud/src/app.ts`.
2. Read the remaining backend routes in full (admin, library, music, user data, collections, Seerr,
   titles, history import, cleanup, online subtitles, invites, cloud, notifications) and the services
   behind them (`direct-https.ts`, `relay-client.ts`, `cloud.ts`, `cleanup.ts`, FFmpeg argument builders).
3. Review the Kotlin modules (`app/modules/vidalune-tv`, `vidalune-codecs`), especially the Cast Connect
   receiver.
4. Read the account pages and Control Center scripts in `cloud/web/`.
5. Read the Windows installer script and tray program in full, and `packaging/apt/`.
6. Read every migration's SQL.
7. Compare `README.md` with the implementation.
8. Run `osv-scanner`, `gitleaks` (over the full history) and `semgrep` where they can be installed.

## Remaining coverage

Roughly: the security core (auth, sessions, tokens, access, relay, paths, subprocesses, workflows,
packaging) is covered; about half of the backend route code and most of the account-service helper
modules were checked only for guards and patterns; most of the website and app UI code, the Kotlin
modules and the migrations' SQL were not read line by line. The audit should not be treated as complete
until the outstanding tasks above are done.
