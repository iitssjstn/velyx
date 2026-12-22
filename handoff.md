# Vidalune · overdracht 22 december 2026

## Stand van de repository

- **Versie 0.20.56** (versionCode `20056`) staat op branch `claude/request-tvdb-progress` en bevat #247, #248, #249, de voortgang van series zonder TVDB-ID, de opruimfixes en deze overdracht (#250). Hieronder staat de stand van vóór die versie, met bij de openstaande punten wat er intussen gebeurd is.
- Gecontroleerde basis is [main op d78eac9](https://github.com/iitssjstn/velyx/commit/d78eac9a10891d2c35180abefdf63101b13d0864). PR’s #247, #248 en #249 zijn gemerged. Bij de controle stonden er geen PR’s open.
- De laatste gecontroleerde release is [v0.20.55](https://github.com/iitssjstn/velyx/releases/tag/v0.20.55) op `08ba00f` (#246). De [releasecontrole](https://github.com/iitssjstn/velyx/actions/runs/50386402867) is geslaagd. Android gebruikt versionCode `20055`.
- **`main` en de release tonen hetzelfde versienummer, maar bevatten verschillende code.** De drie volgende PR’s hebben geen versieverhoging gekregen. [Vergelijk de wijzigingen](https://github.com/iitssjstn/velyx/compare/v0.20.55...d78eac9).

## Wat draait waar?

| Onderdeel | Stand na #249 |
| --- | --- |
| Mediaserver | [Docker-build geslaagd](https://github.com/iitssjstn/velyx/actions/runs/50725004467). Het nieuwe image bevat de server en de lokale webinterface. |
| Accountservice | [Cloud-build geslaagd](https://github.com/iitssjstn/velyx/actions/runs/50725004545). Dit image levert ook de webinterface op app.vidalune.com. |
| Android, Debian en Windows | De [releaseworkflow](https://github.com/iitssjstn/velyx/actions/runs/50725289028) heeft de pakketbuilds overgeslagen. De APK en AAB van 0.20.55 missen de Android-fix uit #248. De bestaande DEB- en Windows-pakketten missen de latere server- en webwijzigingen. |

De [CI op main](https://github.com/iitssjstn/velyx/actions/runs/50725004526) is groen. Of de eigenaar de images op VPS en mediaserver heeft bijgewerkt, is onbekend. Controleer bij problemen het draaiende image op beide hosts. Alleen het versienummer is onvoldoende.

## Wijzigingen sinds de release

- [#247 · Metadata en aanvragen](https://github.com/iitssjstn/velyx/pull/247). TMDB blijft de primaire bron. Ontbreekt het TVDB-ID, dan probeert Vidalune optioneel TheTVDB en daarna Sonarr op titel en jaar. De webinterface herkent een aanvraag met status `failed` ook bij HTTP 200. Zie `backend/src/services/requests.ts`, `arr.ts` en `frontend/src/components/RequestDialog.tsx`.
- [#248 · Afspelen en stabiliteit](https://github.com/iitssjstn/velyx/pull/248). De muziekbalk blijft zichtbaar op aanvraagpagina’s. Na een netwerkfout probeert de speler één keer te hervatten met een nieuw streamadres. Gelijktijdige streamverzoeken delen een cloudcontrole. Bij uitval geldt twee minuten wachttijd. Ontkoppelen stopt timers en relay. Verder zijn de wekelijkse back-upplanning, late fouten bij doorspoelen en foutmeldingen voor Android-aanvragen aangepast.
- [#249 · Zichtbaarheid TheTVDB](https://github.com/iitssjstn/velyx/pull/249). Beheer → Metadata toont TheTVDB alleen als de gekoppelde server beschikbaarheid vanuit het Control Center meldt. De uitleg en de keuze voor een eigen sleutel verdwijnen ook. Opgeslagen lokale sleutels blijven bewaard. Dit is een wijziging in de interface. Een al ingestelde eigen sleutel kan op de server nog gebruikt worden.

## Openstaande verificatie

1. **Muziek via app.vidalune.com.** Start een nummer, vraag een serie aan die Sonarr niet kan toevoegen en controleer na de foutmelding de balk, afspeelpositie en wachtrij. De oorspronkelijke uitval enkele seconden na de melding is niet live gereproduceerd. De netwerkherstelcode bewijst de oorzaak niet. Begin bij `frontend/src/lib/music-player.tsx` en `backend/src/services/cloud.ts`.
2. **Serie zonder TVDB-ID: opgelost in 0.20.56**, nog met een echte Sonarr te bevestigen. Het gemelde voorbeeld was *The Trials of Karen Read* (2026). Controleer met echte Sonarr of aanvragen én voortgang werken. Het gevonden ID wordt nu bij de aanvraag bewaard en `downloadOf()` gebruikt dat.
3. **Kandidaten uit de statische review.** Opruimen en een ontbrekende submount zijn nagebootst, bevestigd en opgelost in 0.20.56 (zie `PLANNING.md`). Controleer nog overlappende FFmpeg-runs en snel achter elkaar doorspoelen. Die laatste twee zijn niet live bevestigd. Gebruik geen productiemedia voor verwijdertests.

## Werkafspraken

- Lees `AGENTS.md` en `PLANNING.md`. Controleer de actuele stand van `main`, tags en open PR’s voor vervolgwerk.
- Werk eerst op een aparte branch. **Open pas een PR wanneer de eigenaar dat expliciet vraagt**, ook bij een concept-PR. Merge alleen met toestemming voor die PR. Geen geplande controles of PR-abonnementen.
- Werk bij een release de pakketversies, lockfiles en `app/app.json` samen bij. Neem de Android-wijzigingen sinds de vorige tag mee.
- Geen sessielinks of geheimen in commits of PR’s. Houd de documentatie in het Nederlands.
