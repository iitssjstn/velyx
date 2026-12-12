# Handoff (12 dec)

## Goal

Vidalune verder bouwen op verzoek van de eigenaar, één PR per versie, alles gelijk op website, telefoon en tv
(zie `PLANNING.md`, werkafspraken). De laatste opdracht was 0.20.28 afmaken en mergen ("Merge het maar als alles groen
is"). Dat is gedaan. Er is nu geen open opdracht.

## Staat van de PR

- 0.20.28: [iitssjstn/velyx#217](https://github.com/iitssjstn/velyx/pull/217) is op 11 dec gemerged, op verzoek van de
  eigenaar.
  - Alle checks waren groen: app, test, image en docker.
  - De merge-commit op `main` is `0a7df92`.
- Release `v0.20.28` is compleet. Gecontroleerd op 12 dec, deze bestanden staan erbij:
  - `vidalune-0.20.28.apk`
  - `vidalune-0.20.28.aab`
  - `vidalune_0.20.28_amd64.deb`
  - `vidalune_0.20.28_arm64.deb`
  - `vidalune-0.20.28-setup.exe`
- Branch `claude/dazzling-einstein-c1hf7k` staat één commit voor op `main`: `5c465a7`. Die commit bevat alleen de
  planningsupdate "0.20.28 gemerged", plus deze handoff. Er staat geen open PR.
- Door de eigenaar te doen: server, accountservice (die levert de website mee) en de app bijwerken.

## Wat er in 0.20.28 zit

Voor elk onderdeel staan de details en het aantal tests in `PLANNING.md` onder "Versie 0.20.28".

1. **Vensters vanuit de bovenbalk** (alleen de website). `Modal` tekent zich nu via `createPortal` op `document.body`.
   - Oorzaak: door `backdrop-blur` op de bovenbalk viel het venster half buiten beeld.
2. **Voortgang bij snel wisselen van kwaliteit** (website, telefoon en tv).
   - Nieuw: `heldAt` en `carryPosition` in `lib/streamSwitch.ts`, in zowel `frontend/` als `app/`.
3. **Losse aflevering verwijderen** (⋯-menu, alleen beheerders).
   - Server: `POST /api/admin/titles/delete` accepteert nu ook `episode`.
4. **Strookje onder de zijbalk van Beheer**: in `AdminLayout` staat nu `md:-mb-16` en op de inhoud `md:pb-16`.
5. **Aftiteling van films met de hand** (website en app, Beheer > Intro's en aftiteling > Films).
   - Database: kolom `movie_segments.manual`, migratie `0039_movie_credits_manual`.
   - Server: `GET`, `PUT` en `DELETE` op `/api/admin/segments/movies[/:id]`.
6. **Meer genres**: `CATALOG_GENRES` met alle TMDB-genres, 19 voor films en 14 voor series. Talkshow en Nieuws zijn
   weggelaten.
   - De lijst staat in `frontend/src/components/Discover.tsx` en `app/src/lib/discover.ts`.
   - Home heeft 5 rijen erbij: Avontuur, Misdaad en Romantiek (films), Animatie en Documentaire (series).

## Active files (laatste wijzigingen)

- `frontend/src/components/Discover.tsx`, `frontend/src/pages/Genres.tsx`, `frontend/src/pages/Browse.tsx`,
  `frontend/src/components/Layout.tsx`
- `frontend/src/i18n/en/requests.ts`, `frontend/src/i18n/nl/requests.ts`, `frontend/src/i18n/i18n.test.tsx`
- `app/src/lib/discover.ts`, `app/src/lib/i18n.ts`, `app/src/components/GenreBrowser.tsx`
- `README.md`, `PLANNING.md`

## Failed attempts

- Een verkeerde type-import in `Discover.tsx`: `typeof import(...).default` werkte niet, want `requests` is een named
  export. Opgelost met `import type { requests }`.
- De i18n-test faalde op western, reality en soap: die zijn in het Engels en het Nederlands hetzelfde. Ze staan nu in de
  lijst met toegestane uitzonderingen.
- `npm run lint` in de hoofdmap gaf 2296 fouten. Die kwamen allemaal uit `.claude/worktrees`.
  - Gebruik daarom `npx eslint . --ignore-pattern '.claude/**'`.
  - Daarmee geeft lint 0 fouten en de 4 bekende waarschuwingen.

## Specific next steps

1. Niets bouwen tot de eigenaar het zegt.
2. Open kandidaten uit de planning:
   - **0.20.29: Bazarr koppelen.** Ondertitel opnieuw zoeken, gelijk zetten met het geluid en vertalen via Bazarr.
     - De eigenaar is akkoord met een eigen versie hiervoor.
     - Vóór het bouwen navragen welke Bazarr-versie de eigenaar draait.
     - De API-sleutel komt in Beheer > Koppelingen, niet in compose.
   - Nog niet op echte apparaten bekeken:
     - de pincode bij profielen;
     - meldingen, reden bij afwijzen en anime met een echte Sonarr of Radarr;
     - de onderdelen van 0.20.28 op telefoon en tv.
3. Begint er een nieuwe versie:
   - Eerst `git fetch origin main` en de branch op `origin/main` zetten. De planningscommit `5c465a7` gaat mee met de
     eerstvolgende PR.
   - Volgende versie: 0.20.29, versionCode 20029.
   - Bijwerken: alle `package.json`'s, `app/app.json` en beide lockfiles.
4. Afspraken:
   - Geen sessielink in commits, PR's of andere repo-teksten.
   - Geen geplande checks en geen PR-abonnement.
   - GitHub alleen via `gh api` REST.
