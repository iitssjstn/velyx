Lees eerst de planning: die bevat de werkafspraken, de stand van zaken en de werklijst van de
eigenaar. Houd hem bij tijdens het werk.

@PLANNING.md

## Kaart van de repo
- Server (npm-workspace `backend`): `backend/src/` (`routes/`, `services/`, `auth/`), DB `backend/src/db/schema.ts`, migraties `backend/drizzle/`, tests `backend/test/`.
- Scanner/metadata: `backend/src/services/scanner.ts`, `scan-manager.ts`, `metadata.ts`, `tmdb.ts`, `music-scanner.ts`.
- Afspelen/FFmpeg/HLS: `backend/src/playback/` (`hls.ts`, `remux.ts`, `transcode.ts`, `quality.ts`, `direct-play.ts`).
- Website: `frontend/src/` (`pages/`, `components/`, `lib/`, `i18n/`).
- Accountservice (vidalune.com, relay, cast-speler): `cloud/src/`, `cloud/web/`, `cloud/drizzle/`.
- App (Expo, telefoon en tv, geen workspace): `app/src/` (`app/`, `components/`, `lib/`).
- Gedeelde types (geen gedeeld pakket): website `frontend/src/lib/types.ts`, app `app/src/lib/types.ts`; de bron is de server (`backend/src/routes/`).
- Kotlin (`app/modules/`), C#/NSIS (`packaging/windows/`), shell (`packaging/`, `scripts/`, `.github/scripts/`), workflows (`.github/workflows/`): alleen openen als de taak er expliciet om vraagt.

## Verboden paden
Nooit lezen, `grep`-pen of indexeren: `node_modules/`, `dist/`, `build/`, `.next/`, `coverage/`, `package-lock.json` en andere lockfiles, `.ts`-videosegmenten, `.m4s`/`.m3u8`-output, `data/` en tijdelijke transcode-mappen, mediabestanden, `bin/`, `obj/`, `.gradle/`.

## Lees- en zoekbudget
- Zoek eerst gericht met `rg -n --max-count 20 <patroon> <één submap>`; lees daarna alleen de relevante regelbereiken, geen hele bestanden.
- Herlees geen bestand dat in deze sessie al gelezen en niet gewijzigd is.
- Ontbreekt een pad of eis: hooguit één korte verduidelijkingsvraag; niet breed door de repo gokken.

## Commando's (output afknotten)
- Typecheck per pakket: `npm run typecheck --workspace backend 2>&1 | head -n 40` (ook `frontend`, `cloud`); app: `cd app && npm run typecheck 2>&1 | head -n 40`.
- Test voor één bestand: `npx vitest run <pad/naar/test>` vanuit `backend/`, `frontend/`, `cloud/` of `app/` (nooit de hele suite na een kleine wijziging).
- Lint alleen gewijzigde bestanden: `npx eslint <bestanden> 2>&1 | head -n 40`.
- FFmpeg-debug: altijd `ffmpeg -hide_banner -loglevel error ... 2>&1 | tail -n 30`.
- Geen `npm run build`, `npm test`, `npm run typecheck` of `npm run lint` in de root bij lokale wijzigingen.

## Werk- en antwoordstijl
- Pas een API-vorm eerst aan in de server (route en Zod-schema), daarna in `frontend/src/lib/types.ts` en `app/src/lib/types.ts`.
- Minimale diffs; herschrijf geen omliggende code, imports of formatting die niet bij de taak horen.
- Geef na afloop alleen gewijzigde paden, het gedraaide check-commando en de uitkomst, in hooguit 5 regels; geen codeblokken herhalen of lange samenvattingen.
- Meld direct dat de taak klaar is, zodat een nieuwe taak in een schone sessie kan starten.
