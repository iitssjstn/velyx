# Repository audit: iitssjstn/velyx (Vidalune)

- Date: 17 December 2026
- Commit audited: `45359b6` (main, version 0.20.50)
- Kind of audit: read-only code and configuration review, plus local tools (tests, typechecks, lint,
  `npm audit`). Nothing in the code was changed. No external system or production service was tested
  or contacted.
- Coverage: see `AUDIT_PROGRESS.md`. Not every one of the 1,187 tracked files was read line by line.
  The security-relevant code (authentication, sessions, tokens, access checks, the relay, file paths,
  subprocesses, the CI workflows and the packaging) was read; most UI code and tests were only
  scanned for risky patterns. **This audit is therefore not complete**, and the findings below are not a
  guarantee that no other problems exist.

## Fix status (0.20.52)

Fixed in 0.20.52: D1 and D2 (`npm audit` 0 everywhere), S1 and the cover size bug, S2, S3 (the owner chose: a PIN is
required to leave a kids profile), S4 (setup code from outside the home network), S5 (libraries refused in Vidalune's
own folders and in system folders; `MEDIA_ROOTS=/` stays for the `.deb`), S6 (3000 new images per hour per account, and a
25 MB cap). Left as they are: S7 (rate-limited already), S8, S9 and S10 (INFO; S10 is solved by mail verification once mail
is set up). The rest of the audit (see `AUDIT_PROGRESS.md`) still has to be done.

## Second pass (17 Dec, after 0.20.52)

The outstanding list in `AUDIT_PROGRESS.md` was worked through after the fixes. New findings:

### [MEDIUM] Migrations that rebuild a table delete the rows that point to it (B1)

**Fixed in 0.20.52:** both migrators turn foreign keys off around the migrations and check them afterwards; tests in `cloud/test/migrations.test.ts` and `backend/test/migration-rebuild.test.ts`. No existing migration changed.

- Where: `cloud/src/db/client.ts` and `backend/src/db/client.ts` (both set `PRAGMA foreign_keys = ON` before
  `migrate()`), and `cloud/drizzle/0014_direct_port_8443.sql`.
- What: Drizzle runs all pending migrations in one transaction. SQLite ignores `PRAGMA foreign_keys=OFF`
  inside a transaction, so the `PRAGMA foreign_keys=OFF` that drizzle-kit writes at the top of a table
  rebuild does nothing. `DROP TABLE servers` then cascades (`ON DELETE cascade`) into memberships, tickets,
  invites, relay traffic, detection data and the other tables that reference `servers`.
- Proof: a fresh account-service database migrated to 0013, one account, one server and one membership,
  then 0014 applied: the membership count went from 1 to 0.
- Impact now: 0014 ran in production in early October; whatever those tables held then was emptied (the
  server rows themselves were copied). Fresh installs are not affected. The risk is the next drizzle-kit
  rebuild of a table that others reference, in either database: it would silently wipe those rows (on the
  server: watch history, lists, sessions and so on, depending on the table).
- The server's rebuilds so far (`0018 retired_items`, `0037 seerr_requests`) drop tables nothing references,
  so they were safe.
- Fix: in both `client.ts` files run `migrate()` with `foreign_keys = OFF`, then `PRAGMA foreign_key_check`
  (fail the start if it reports anything), then turn it back on. Add a test that migrates a database with
  child rows through a rebuild and checks they survive.

### [LOW] Setup code is skipped behind a reverse proxy that is not trusted (S11)

**Fixed in 0.20.52:** a forwarded request that Fastify did not trust always needs the code (`SetupCode.needed`); test in `auth.test.ts`; README notes it.

- Where: `backend/src/services/setup-code.ts` (`needed(ip)` uses `isHomeAddress`).
- What: behind a reverse proxy (for example a proxy container in front of Docker) without `TRUST_PROXY`, every
  visitor arrives from the proxy's private address, so an unconfigured server reached through the proxy asks
  no setup code. The same counts for the home address the server learns.
- Fix: also ask the code when the request carries `X-Forwarded-For` from a proxy that is not trusted, and say
  in the README that `TRUST_PROXY` matters here.

### [LOW] The tray program opens an update link on any host, also over http (S12)

**Fixed in 0.20.52:** the server passes only https links to vidalune.com or a subdomain (`trayUpdate`), and the tray program checks the same before opening.

- Where: `packaging/windows/tray/VidaluneTray.cs` (`InstallerUrl`).
- What: the link is built from the address in the update information (`http` or `https`, any host). It comes
  from the account service, so this needs that service or the server's status file to be wrong first.
- Fix: only `https`, and only vidalune.com; otherwise the fixed address.

### Checked in the second pass and found in order

- Every `/api/ceo/*` route (23 in `ceo.ts`, plus detection, mail, TMDB, subtitles and billing) checks the CEO
  first; settings writes are rate limited and logged.
- Account service: state-changing requests are refused from other origins and must be JSON (no form posts);
  `/api/server/*` needs the server's secret; downloads only serve names that match the release patterns;
  install scripts only put fixed values into the compose file.
- Cast player on the TV: every server-provided text goes through `esc()` before `innerHTML`.
- Cast Connect (Kotlin and `castConnect.ts`): the sender's data is checked (kind, positive id, track and audio
  numbers, subtitle key pattern); a server id only selects among the account's own servers.
- Relay client: overwrites `X-Forwarded-For` with the address the relay saw, so a visitor cannot pick one.
- Windows installer: data folder only for SYSTEM, administrators and the installing user; firewall only on
  private and domain networks; the tray reads only known keys from `vidalune.env`.
- Migrations: the journals match the files; the data copies in the rebuilds are complete (see B1 for the
  cascade).

### Scanners

- gitleaks 8.24.3 over all 220 commits: 74 hits, all placeholder keys in test files. No real secrets.
- osv-scanner 2.0.2 (offline database): no findings except two for `decode-uri-component 0.2.3-vidalune`.
  That is the project's own replacement in `app/vendor/` (0.20.52), which does not have the slow fallback
  these advisories are about; a false positive by name and version.
- semgrep: could not run, its rule registry is not reachable from this environment.

### Still not done

The website and app UI code was not read line by line, nor every backend route; README against the code
was compared only for the parts touched in 0.20.52; `packaging/apt/` was not read in full.

## 1. Executive summary

Vidalune is in a good state for a project of this size. The security model is deliberate and mostly
consistently applied: every API route outside the sign-in routes has an access check, passwords use
Argon2id, session and link tokens are stored only as hashes, media access is checked per library and per
profile, subprocesses get argument arrays (no shell), file paths are resolved with `realpath` and kept
inside the library, the relay refuses media bytes and sandboxes what servers answer, and all GitHub
Actions are pinned to a commit.

All automated checks pass: 900 server tests, 569 website tests, 253 account-service tests and 572 app
tests; all typechecks pass; lint has 0 errors (4 known warnings).

No CRITICAL or HIGH vulnerability was confirmed in Vidalune's own code.

The most important points:

| # | Severity | Title |
|---|----------|-------|
| D1 | MEDIUM | Known vulnerable development dependencies (vite, vitest/tinypool, drizzle-kit/esbuild) |
| D2 | MEDIUM | App dependency `expo-router` pulls in `decode-uri-component`/`query-string` with DoS advisories |
| S1 | LOW | Cover proxy follows redirects before checking the host, and reads the whole body before the size check |
| S2 | LOW | Changing the password on a server has no attempt limit on the current-password check |
| S3 | LOW | A kids profile can switch to the main profile when the main profile has no PIN |
| S4 | LOW | First-run setup is open to whoever reaches the server first (`HOST=0.0.0.0`) |
| S5 | LOW | `.deb` default `MEDIA_ROOTS=/` lets an administrator pick any readable folder as a library |
| S6 | LOW | Any signed-in user can make the server download and keep any TMDB image, including `original` size |
| S7 | LOW | 4-digit profile PIN can be guessed over weeks by someone already signed in to the account |
| S8 | INFO | app.vidalune.com serves every linked server's web interface on one origin |
| S9 | INFO | CSRF check on the server only applies when an `Origin` header is present |
| S10 | INFO | While mail is off, an account the CEO prepared (no password yet) can be claimed by anyone with that address |

Nothing needs an emergency fix. The roadmap at the end puts the dependency updates first, because they
are cheap and remove most of the advisories.

## 2. Architecture overview

- **Monorepo** with npm workspaces `backend`, `frontend`, `cloud`, and a separate Expo project `app/`.
- **Media server (`backend/`)**: Node 22, TypeScript, Fastify 5, Drizzle ORM on SQLite
  (better-sqlite3, foreign keys on, 45 migrations), Zod on input, FFmpeg/FFprobe for analysis, remux,
  HLS, transcoding (VAAPI/NVENC/software, HDR tone mapping), subtitles, thumbnails and intro/credits
  detection. Separate HTTPS listener for direct media (`DIRECT_TLS_PORT`, default 32400) that only
  serves requests with a playback JWT. Integrations: TMDB (own key or via vidalune.com), Seerr,
  Sonarr, Radarr, Lidarr, Bazarr, MusicBrainz, ListenBrainz, OpenSubtitles (via vidalune.com), Plex and
  Jellyfin (watch-history import only).
- **Website (`frontend/`)**: React, Vite, TanStack Query, Tailwind; served by the media server and,
  through the relay, on app.vidalune.com.
- **Account service (`cloud/`)**: vidalune.com. Accounts, server linking, tickets, TV sign-in with a
  code, relay tunnels over WebSocket (`<slug>.vidalune.com`, app.vidalune.com), Cloudflare DNS for
  `<id>.media.vidalune.com`, ACME DNS-01 certificates, TMDB and OpenSubtitles proxies, mail (SMTP,
  Postmark), CEO Control Center, Chromecast receiver on cast.vidalune.com, apt repository and downloads.
- **App (`app/`)**: Expo / React Native for Android phone, tablet and Google TV; Kotlin modules
  `vidalune-tv` (remote keys, Cast Connect receiver) and `vidalune-codecs`; Google Cast sender.
- **Packaging**: Docker image (non-root via `setpriv`, `tini`), Debian packages (systemd unit with
  hardening), apt repository, Windows installer (NSIS) with a C# tray program that runs the server in
  a Job Object.
- **CI/CD**: `ci.yml` (tests on PRs and main), `docker-build.yml` (image and version tag on main),
  `release.yml` (after the image: creates the release, then Debian, Android and Windows in parallel,
  then a completeness check and the account-service image), `cloud-image.yml`.

Trust boundaries that matter most: browser/app → media server (session cookie or app token),
media server → vidalune.com (server secret), visitor → relay → media server (tunnel), Chromecast →
media server (playback JWT in the URL), vidalune.com → Cloudflare and Let's Encrypt (deployment secrets).

## 3. Complete file inspection checklist

The full per-directory list, with how deeply each part was reviewed and what was left out, is in
`AUDIT_PROGRESS.md`. Summary:

| Area | Files | Review depth |
|------|-------|--------------|
| `backend/src` | 134 | Auth, sessions, access, cast tokens, app hooks, media and auth routes, paths, backup, music proxy: read. Other routes: guard scan of every route. Services: pattern scan |
| `cloud/src` | 21 | `app.ts` (accounts, mail links, TV code, tickets, server endpoints), `relay.ts` (media filter, response handling), `crypto.ts`: read. Others: pattern scan |
| `cloud/web` | 23 | Cast receiver (`receiver.js`, `overlay.js`): HTML escaping and CSS read. Account pages: pattern scan |
| `frontend/src` | 374 | Pattern scan (raw HTML, `eval`, token storage, links) |
| `app/src`, `app/modules` | 279 | Token storage, WebView trailer, deep links: targeted. Kotlin: not reviewed |
| `.github` | 9 | All workflows: triggers, permissions, pinning, untrusted input |
| `Dockerfile`, `docker/`, `packaging/` | 23 | Read (except the C# tray program and NSIS script: only scanned) |
| Migrations (`backend/drizzle`, `cloud/drizzle`) | 134 | Journal consistency checked; SQL not read one by one |
| Tests | 129 + app tests | Run, not reviewed |

## 4. Bugs

No functional bugs were confirmed in this audit beyond the items in section 5, all test suites pass,
and the history in `PLANNING.md` shows an earlier bug audit (11 Oct) whose items were fixed with tests.

### [LOW] Cover proxy reads the whole response before it checks the size
- Category: Bug
- File: `backend/src/routes/music-connections.ts`
- Lines: 292-306
- Description: `await response.arrayBuffer()` loads the whole answer into memory; only then is it
  compared with `COVER_MAX_BYTES` (3 MB).
- Evidence: line 303 reads the body, line 304 checks the length; there is no `content-length` check or
  streaming limit before it.
- Impact: a large answer from one of the allowed hosts uses memory for the time of the request. The
  hosts are fixed and trusted, so this is a robustness issue, not an attack path on its own.
- Reproduction: point the route at a large `https://archive.org/...` file of an allowed content type
  (not done in this audit; no external requests were made).
- Recommended fix: reject when `content-length` is larger than the limit, and read the body as a stream
  that stops at the limit.
- Confidence: Confirmed (code), impact Low.

## 5. Security vulnerabilities

### [LOW] Cover proxy follows redirects before checking where they end (S1)
- Category: Security
- File: `backend/src/routes/music-connections.ts`
- Lines: 292-306 (`coverAllowed` at 56-65)
- Description: the URL is checked against the allowed picture hosts, but `fetch` follows redirects on
  its own. The final URL is only checked after the request to it has been made.
- Evidence: `fetch(q.data.url, { signal })` without `redirect: 'manual'`; afterwards
  `coverAllowed(response.url || q.data.url)`.
- Impact: if one of the allowed hosts (`coverartarchive.org`, `archive.org` and subdomains,
  `imagecache.lidarr.audio`) can be made to redirect to another address, any signed-in user can make
  the server send a GET request to that address (for example a service on the home network). The answer
  is not passed back (blind request). Whether such a redirect exists on those hosts was not verified.
- Reproduction: needs an open redirect on an allowed host; not tested (no external requests).
- Recommended fix: `redirect: 'manual'` and follow at most a few redirects yourself, checking
  `coverAllowed` before each one.
- Confidence: Confirmed (code flaw); exploitability Medium.

### [LOW] No attempt limit on the current password when changing it on a server (S2)
- Category: Security
- File: `backend/src/routes/auth.ts`
- Lines: 334-338
- Description: `/api/account/password` checks `currentPassword` with Argon2 but has no limiter, unlike
  sign-in (which has per-address and per-account limits).
- Evidence: no `ProgressiveLimiter`/`check` call in that handler.
- Impact: someone who already has a session (for example a stolen cookie or an unlocked device) can try
  passwords at Argon2 speed to learn the account password and take the account over for good. The
  account service's equivalent route does have a limit (`cloud/src/app.ts`, `limiter.check('password:…')`).
- Reproduction: send repeated POSTs with different `currentPassword` values with a valid session.
- Recommended fix: use the same per-account limiter as sign-in.
- Confidence: Confirmed.

### [LOW] Kids profile can move to the main profile when that has no PIN (S3)
- Category: Security
- File: `backend/src/routes/profiles.ts`
- Lines: 98-113
- Description: switching profiles only asks for a PIN when the target profile has one. A child on a
  kids profile can choose the main profile (or any profile without PIN) and see everything.
- Evidence: `if (target.id !== request.user!.id && target.pinHash) { ... }`.
- Impact: the age limit of a kids profile depends on the main profile having a PIN. This is how the
  feature was designed (PIN is optional), but nothing tells the owner that a kids profile is ineffective
  without it.
- Reproduction: create a kids profile, keep the main profile without PIN, select the main profile.
- Recommended fix: when a kids profile exists, warn on the Profiles screen that the other profiles need a
  PIN, or require a PIN (or the account password) to leave a kids profile.
- Confidence: Confirmed (behaviour), by design.

### [LOW] First-run setup belongs to whoever reaches the server first (S4)
- Category: Security
- File: `backend/src/routes/auth.ts` (setup route), `packaging/deb/vidalune.env`, `Dockerfile`
- Lines: setup handler in `routes/auth.ts`; `HOST=0.0.0.0` in both defaults
- Description: until an administrator exists, `/api/setup` creates the first administrator for any
  caller. The server listens on all interfaces by default.
- Evidence: setup only checks that no administrator exists yet (inside a transaction).
- Impact: a device on the same network (or the internet, if the port was forwarded before setup) can
  claim a fresh install. Common for self-hosted software; the window is short.
- Reproduction: install, and call `/api/setup` from another machine before the owner does.
- Recommended fix: print a one-time setup code in the log/console (and the Windows tray) and require it
  on the setup page.
- Confidence: Confirmed (behaviour).

### [LOW] `.deb` default lets libraries point anywhere on the system (S5)
- Category: Security
- File: `packaging/deb/vidalune.env`, `packaging/deb/vidalune.service`
- Lines: `MEDIA_ROOTS=/`
- Description: on Debian installs every readable folder is a valid media root. Library paths that are the
  filesystem root are refused, but any folder below it is allowed.
- Evidence: `MEDIA_ROOTS=/` in both files.
- Impact: an administrator (or someone with an administrator session) can add a library on, for example,
  `/var/lib/vidalune` or `/home`, and with Cleanup turned on delete files there that the `vidalune` user can
  write. `ProtectSystem=full` protects `/usr`, `/boot` and `/etc`. Needs administrator rights.
- Reproduction: add a library on a non-media folder as an administrator.
- Recommended fix: refuse libraries inside `DATA_DIR`, the install folder and well-known system folders;
  or ask for explicit media roots on install.
- Confidence: Confirmed (configuration), impact needs administrator access.

### [LOW] Any signed-in user can fill the image cache (S6)
- Category: Security
- File: `backend/src/routes/media.ts`, `backend/src/services/images.ts`
- Lines: `media.ts` 754 onwards
- Description: `/api/images/:size/:file` fetches any TMDB file name that matches the pattern, in any
  allowed size including `original`, and keeps it.
- Evidence: the file name is only checked against `^[A-Za-z0-9_-]{1,128}\.(jpg|jpeg|png|webp|svg)$`.
- Impact: a viewer account can make the server download many large images and use disk space. SVG is
  allowed but served from the image route under the server's CSP.
- Reproduction: request many different existing TMDB image names in `original` size.
- Recommended fix: only serve names that belong to a title in the database, or limit per user.
- Confidence: Confirmed (behaviour), impact Low.

### [LOW] 4-digit profile PIN (S7)
- Category: Security
- File: `backend/src/routes/profiles.ts`
- Lines: 68, 104-113
- Description: 5 free tries, then a wait that doubles from 30 s up to 15 minutes; the counter is
  forgotten after an hour without tries.
- Evidence: `ProgressiveLimiter({ freeAttempts: 5, baseDelayMs: 30_000, maxDelayMs: 15 * 60_000 })`.
- Impact: someone signed in to the account can try about 100 PINs a day, so a PIN is found in weeks. A
  PIN is a household lock, not a password, so this is acceptable, but worth knowing.
- Recommended fix: none needed; optionally notify the account owner after many wrong PINs.
- Confidence: Confirmed.

### [INFO] One origin for every server on app.vidalune.com (S8)
- Category: Architecture
- File: `cloud/src/app.ts`
- Lines: `proxyToChosen` (around 470-525)
- Description: app.vidalune.com serves the same web interface for every linked server, and passes `/api`
  to the chosen server. Cookies are kept apart per server by a prefix, `Domain=` is removed, and every
  server answer gets `Content-Security-Policy: default-src 'none'; sandbox`.
- Impact: the protections are sound; the remaining risk is that a malicious server owner's JSON is
  rendered by the shared web interface on that origin. React escapes text, and no raw HTML rendering was
  found in the website (`dangerouslySetInnerHTML` is not used). Keep it that way.
- Confidence: High (design note, no vulnerability found).

### [INFO] CSRF check only when an `Origin` header is present (S9)
- Category: Security
- File: `backend/src/app.ts`
- Lines: 557-574
- Description: state-changing API calls are refused when `Origin` names another host, and bodies must be
  JSON. A request without `Origin` and without a content type passes.
- Impact: current browsers send `Origin` on cross-site POST, PUT and DELETE, and session cookies are
  `SameSite=Lax`, so no attack path was found. It is defence in depth that depends on browser behaviour.
- Recommended fix: optionally require `Origin` (or `Sec-Fetch-Site: same-origin`) for cookie-authenticated
  requests.
- Confidence: High.

### [INFO] Prepared accounts can be claimed while mail is off (S10)
- Category: Security
- File: `cloud/src/app.ts`
- Lines: `POST /api/account` (around 625-647)
- Description: an account the CEO created without a password is taken over by whoever signs up with its
  address. With mail set up this goes through a link to that address; without mail it happens at once.
- Impact: already known and documented in `PLANNING.md` (bug 8, decision of 11 Oct). Mail is set up in
  production, so only relevant if mail is turned off and never was set up.
- Confidence: Confirmed, accepted risk.

### Checked and found in order
- Every backend route has `requireUser`, `requireAdmin` or an equivalent guard, except the intended
  public ones (health, server info, setup, sign-in, SSO, app ticket, logout).
- Passwords: Argon2id (19 MiB, t=2), timing-equal answer for unknown accounts, limits per address and
  per account on both services.
- Session, link, invite, ticket and TV tokens: 32 random bytes, stored as SHA-256 hashes, single use where
  meant. Link codes are 8 characters from 31 (about 40 bits) with a 10-minute lifetime and per-account limits.
- Server secrets compared with `timingSafeEqual`.
- Playback JWTs: HS256 with a derived key, bound to one file or path and one session, at most 8 hours, a
  chain of at most 12 hours; sessions that end stop them.
- File access: `realpath` inside the library root; backup restore only from named files in the backup
  folder; `VACUUM INTO` with escaped paths.
- Subprocesses: `spawn`/`execFile` with argument arrays; FFmpeg with `-protocol_whitelist file`.
- Chromecast receiver: text put into HTML is escaped; the subtitle style is turned into CSS only through
  colour parsing (`cssColor`) and numbers.
- Relay: server answers cannot crash the service (head parsed in try/catch), media paths are decoded before
  they are checked, request bodies are capped at 8 MB, queue capped.
- No secrets in the repository (pattern scan; the two `vidalune.env` files contain only defaults).

## 6. Dependency audit

Tool: `npm audit` (registry advisories, 17 Dec 2026). `osv-scanner` was not available.

### [MEDIUM] Vulnerable development dependencies in the workspaces (D1)
- Category: Security
- File: `package-lock.json`, `frontend/package.json`, `backend/package.json`
- Description: 8 advisories (1 critical, 7 moderate):
  - `vite` 8.3.5 (direct, website): GHSA-p4f5-76q4-ffq7, remote code execution through a dev server that
    is reachable from the network. Fixed in a newer 8.3.x.
  - `drizzle-kit` with `@esbuild-kit/*` and `esbuild` (moderate): fix only through a major version change.
  - `glob`, `minimatch`, `semver` (moderate, ReDoS and pattern issues): fixes available.
- Impact: these are development tools. They are not in the Docker image or the packages
  (`vite` builds the website; `drizzle-kit` makes migrations). The vite issue only matters when someone
  runs `npm run dev` with the dev server reachable from the network; the config does not set `host`.
- Recommended fix: `npm audit fix` for vite, glob, minimatch and semver; plan the drizzle-kit upgrade
  separately.
- Confidence: Confirmed (tool output).

### [MEDIUM] App dependencies (D2)
- Category: Security
- File: `app/package-lock.json`, `app/package.json`
- Description: 11 advisories (3 critical, 3 high, 5 moderate):
  - `vitest` 3.x with `tinypool` and `@vitest/mocker` (critical): test runner only; fix is vitest 5.
  - `vite` (critical, through vitest): dev server issue as above.
  - `expo-router` → `query-string` → `decode-uri-component` (high): denial of service by malformed
    percent-encoding. This code is in the shipped app (deep links). Fix needs a newer expo-router major.
  - `expo` → `@expo/fingerprint`, `minimatch`, `semver` (moderate, build tooling).
- Impact: only the `decode-uri-component` issue reaches the shipped app; the worst case is the app hanging
  on a crafted `vidalune://` link, which the user has to open.
- Recommended fix: update vitest in the app to the current major; plan the Expo SDK upgrade that brings the
  newer expo-router.
- Confidence: Confirmed (tool output); impact in the app: Medium.

## 7. Docker and infrastructure

- `Dockerfile`: multi-stage, `node:22-bookworm-slim` by tag (not by digest), FFmpeg from Debian, `tini` as
  PID 1, drops to `PUID:PGID` with `setpriv` and clears extra groups (keeps only the GPU device groups).
  Health check on `/health`. In order.
- [INFO] Base image by tag, not digest: rebuilds can pick up a different image. Pinning by digest with
  automatic update PRs makes builds reproducible.
- `docker/docker-entrypoint.sh`: only changes ownership of files with the wrong owner; `set -eu`. In order.
- `packaging/deb/vidalune.service`: runs as `vidalune`, `NoNewPrivileges`, `ProtectSystem=full`,
  `PrivateTmp`. Could add `ProtectHome=read-only` where media is not in home folders. See S5 for
  `MEDIA_ROOTS=/`.
- `packaging/deb/postinst`: env file `root:vidalune 0640`, data folder `0750`. In order.
- Windows (`installer.nsi`, tray program): permissions on the data folder were fixed in 0.19.100 per
  `PLANNING.md`; the scripts were only scanned in this audit, not read in full.

## 8. CI/CD

- All 46 `uses:` lines are pinned to a full commit SHA (checked by pattern).
- No `pull_request_target`. `release.yml` runs on `workflow_run` of the Docker workflow, which only runs on
  pushes to `main`, tags and by hand, so fork code cannot reach release secrets.
- Workflows declare `permissions` at the top; release workflows need `contents: write`.
- Untrusted event fields (branch names, PR titles) are not put into `run:` scripts; values are passed
  through `env:`.
- [INFO] `windows.yml` runs on `pull_request` with `contents: write` declared at workflow level; for PRs
  from forks GitHub gives a read-only token anyway, and only the owner pushes branches here. Narrowing the
  permission per job would make that explicit.
- [INFO] `android.yml` and the other called workflows use `cancel-in-progress: true` keyed on the commit;
  `PLANNING.md` records one release where a cancelled Android build left the release incomplete. The
  `check` job in `release.yml` now catches that.

## 9. Frontend and backend

- Backend error handler returns raw messages for 4xx errors and full detail (message and stack) for 500
  errors only to administrators; tokens are removed from logged URLs. In order.
- CSP: `script-src 'self'` (plus gstatic for Cast), `frame-ancestors 'self'`, no inline scripts. HSTS is
  off on the server itself (it often runs on plain HTTP at home); behind HTTPS a proxy can add it.
- Website: no raw HTML rendering found; session in an `httpOnly`, `SameSite=Lax`, signed cookie.
- App: tokens in `expo-secure-store` (`lib/session.tsx`, `app/cloud.tsx`); the trailer WebView only allows
  `https://` origins, no new windows, and opens other links outside the app.
- Account service: `__Host-` session cookie, CSP with `script-src 'self'` and `frame-ancestors 'none'`,
  Origin check for browser requests, JSON-only bodies, 64 KB body limit.

## 10. Database

- Server: 45 migrations, journal matches the files (last `0044_music_radio`). Account service: 21
  migrations (last `0020_home_address`). 46 indexes in the server schema; every foreign key in the server
  schema declares `onDelete`.
- Backups: `VACUUM INTO` snapshot plus `tar`, verified before restore, a safety copy before restoring,
  and a copy before each migration run.
- The SQL of each migration was not reviewed one by one.

## 11. Performance

No new measurements were made in this audit (the owner's hardware is a 2-core server with a NAS; see
`PLANNING.md`). Observations from the code:
- [INFO] `/api/images` and the cover proxy hold whole images in memory (fine at these sizes).
- [INFO] Several in-memory maps (TV codes, handoffs, rate limiters, `seen`) have size caps or periodic
  clean-up; the `seen` map is cleared at 100,000 entries. In order.
- The largest files (`cloud/src/app.ts` 1,767 lines, `cloud/src/ceo.ts` 1,231, `backend/src/db/schema.ts`
  1,212) are hard to review; see section 14.

## 12. README and documentation

- `README.md` was not checked line by line against all features in this audit.
- `PLANNING.md` is very long (well over 2,000 lines) and is loaded into every session through
  `CLAUDE.md`. Moving old version notes into an archive file would make it easier to read and cheaper to load.
- `handoff.md` and `.claude/skills/` were noted but not reviewed.

## 13. Missing tests

Coverage is broad (2,294 tests in total, all passing). Gaps seen during this audit:
- No test that `/api/account/password` on the server limits attempts (it does not; see S2).
- No test that the cover proxy refuses a redirect to another host (see S1).
- The React Native screens and the Kotlin modules have no automated tests (known; `PLANNING.md` lists
  checks to do on a real phone and TV).
- No coverage measurement is run in CI, so the real coverage percentage is unknown.

## 14. Technical debt

- Very large modules: `cloud/src/app.ts` (all account-service routes in one function), `cloud/src/ceo.ts`,
  `backend/src/db/schema.ts`, `segments/detector.ts`. Splitting the account service by area (accounts, TV
  sign-in, servers, relay glue) would make review easier.
- Old names still around on purpose (`velyx` CLI, `VELYX_DEV_BACKEND`), documented in `PLANNING.md`.
- `drizzle-kit` and the Expo SDK are behind and need major upgrades (section 6).
- `PLANNING.md` size (section 12).

## 15. Recommended improvements

Short list; details are in each finding.
1. Update the development dependencies that have patch-level fixes (vite, glob, minimatch, semver) and
   vitest in the app.
2. Limit attempts on the server's password change (S2).
3. Make the cover proxy follow redirects by hand and stream with a size cap (S1 and the bug in section 4).
4. Warn about kids profiles when other profiles have no PIN (S3).
5. A one-time setup code for a fresh install (S4).
6. Plan the Expo SDK / expo-router upgrade and the drizzle-kit upgrade.
7. Pin the Docker base image by digest.

## Prioritized remediation roadmap

**Priority 1: critical security and data integrity**
- Nothing confirmed in this category.

**Priority 2: high-impact bugs and vulnerabilities**
- D1: `npm audit fix` for vite, glob, minimatch, semver in the workspaces (small, low risk).
- D2: vitest upgrade in the app; plan the expo-router (Expo SDK) upgrade.

**Priority 3: medium-impact reliability and performance**
- S2: attempt limit on the server's password change.
- S1 and the cover-proxy bug: redirects and size cap.
- S3: warning or PIN requirement for kids profiles.
- S4: setup code for fresh installs.
- S5: refuse libraries in system and data folders on `.deb`.

**Priority 4: low-risk improvements and documentation**
- S6, S7, S9: image cache limit, PIN notice, stricter Origin check.
- Docker base image by digest; per-job permissions in `windows.yml`.
- Split `cloud/src/app.ts`; archive old parts of `PLANNING.md`.
- Finish the parts of this audit that were not done (see `AUDIT_PROGRESS.md`).
