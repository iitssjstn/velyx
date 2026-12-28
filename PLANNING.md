# Planning

Het geheugen van Claude tussen sessies: werkafspraken, stand van zaken en de werklijst van de
eigenaar. Elke sessie begint met dit bestand (via `CLAUDE.md`). Werk het bij zodra er iets verandert:
een nieuwe melding of wens van de eigenaar, een besluit, iets dat klaar is of een release.

Er wordt alleen iets gebouwd als de eigenaar het zegt.
Eén PR per versie; een nieuwe versie pas als de vorige release compleet is.

## Stand van zaken
- **Nog open** (23 dec, op de vraag van de eigenaar "Zijn de meeste issues nu uit vidalune?"; niets hiervan bouwen tot hij het
  zegt): (1) muziek die stopte na een mislukte aanvraag via app.vidalune.com: niet nagebootst, oorzaak onbekend; (2) series
  zonder TVDB-ID: seriepagina, link naar Sonarr, verwijderen en Bazarr zoeken op `shows.tvdb_id` (zie "Voortgang bij een serie
  zonder TVDB-ID"); (3) `axios` 1.20.0 (via `acme-client` in de server) heeft bekende lekken, `npm audit fix` lost het op.
  Door de eigenaar te bevestigen: Dolby op soundbar/tv en bij casten, het audiomenu op de tv (0.20.60), 0.20.59 op telefoon en tv, laden bij een tweede keer
  starten (oktober), Lidarr, Bazarr, pincode.
- **Versie 0.20.65** (28 dec, branch `claude/dazzling-einstein-c1hf7k`; PR #260 gemerged 28 dec, "Merge als alles groen is", alle checks groen; release niet gevolgd): **Quick Setup**. Eigenaar (28 dec): "Heeft
  vidalune quick setup al?"; na het voorstel met een stap voor de kijkgeschiedenis: "Begin maar, maak het wel op een branch zodat
  werk altijd opgeslagen is". Server en website; de app verandert niet (een nieuwe server stel je op de website in). Bevat ook
  0.20.62 t/m 0.20.64 van `main`.
  - Na het aanmaken van de beheerder opent Beheer > Quick Setup (`QuickSetup.tsx`): Bibliotheken (uitleg voor Docker, `.deb` of
    Windows), Vidalune-account, Buitenshuis, Andere diensten (Sonarr, Radarr, Seerr, Bazarr, Lidarr), Kijkgeschiedenis en
    Overzicht. Het zijn dezelfde panelen als elders in Beheer (`LibrariesPanel guide`, `CloudPage part`), dus wat al ingesteld is
    staat er en blijft. Elke stap is over te slaan.
  - Overzicht: klaar, niet ingesteld of vraagt aandacht, uit de echte stand van de server (niet uit wat aangeklikt is).
  - Server: `GET/PUT /api/admin/setup-guide` (`setupGuide` in de instellingen: open, stap, kijkgeschiedenis meegenomen; alleen
    beheerder, Zod strikt). Alleen een nieuwe installatie begint open; dan staat er een herinnering op het Dashboard ("Verdergaan"
    of "Niet meer tonen"). Bestaande servers krijgen die niet, maar kunnen de pagina wel openen.
  - Doorlopen in een browser op een lege testserver (pc en telefoonformaat). Niet getest: koppelen met een echt account en echte
    diensten vanuit Quick Setup, en een schone Windows- of `.deb`-installatie. Na de release: server en accountservice bijwerken.
- **Versie 0.20.64** (27 dec, branch `claude/project-thread-i2rzcn`): annuleren stopt ook de download. Eigenaar (27 dec): "Als de
  request geannuleerd wordt dan verwijderd hij niet de actieve download". Tot nu toe haalde annuleren alleen de aanvraag weg.
  Nu (`stopFetching` in `requests.ts`, `withdraw` in `arr.ts`, ook voor aanvragen via Seerr als Radarr/Sonarr gekoppeld zijn):
  de downloads van die titel (bij een serie alleen de seizoenen van de aanvraag) gaan uit de wachtrij en uit de downloadclient
  (niet op de blocklist); de film of die seizoenen worden niet meer gevolgd; staat er nog niets op schijf, dan gaat de titel uit
  Radarr/Sonarr. Wat op schijf staat blijft. Seizoenen die een andere open aanvraag nog wil blijven ongemoeid. Radarr/Sonarr
  onbereikbaar: de aanvraag gaat toch weg en de website waarschuwt dat de download misschien nog loopt. Niet tegen een echte
  Radarr/Sonarr getest (nagebootst).
- **Versie 0.20.63** (27 dec, branch `claude/project-thread-i2rzcn`): de aanvraagpagina van de website zei onder de knoppen
  altijd "De aanvraag gaat naar Seerr", ook als Vidalune de aanvragen naar Radarr/Sonarr stuurt. Eigenaar (27 dec, screenshot):
  "Dit staat er nog terwijl ik het vidalune laat lopen". Die regel was in 0.20.27 vergeten (alleen het venster volgde `via`);
  nu dezelfde tekst als het venster (`requestHint`). App had het al goed. Alleen de website; test faalt op de oude code.
  Let op: kiest de server Vidalune maar heeft Sonarr of Radarr nog geen profiel en map, dan gaat die soort echt naar Seerr.
- **Versie 0.20.62** (26 dec, branch `claude/project-thread-ndxd2p`, PR #257; met 0.20.61 erin, een tag `v0.20.61` komt er niet):
  intro, aftiteling en recap beter herkennen. Eigenaar (26 dec): aftiteling op licht papier met bewegende tekeningen werd gemist;
  "We moeten echt de intro en outro detectie zo maken dat elke serie goed gevonden wordt ook de recap"; na de metingen "Bouw maar
  en voeg daarna de PR's samen" (één keer opnieuw analyseren in plaats van twee keer). Alleen de server.
  - **Aftiteling in beeld**: namen in het midden met een rustige strook eromheen tellen als tekst over het beeld (`centredText`),
    ook op licht papier met tekeningen (niet onderin of naast het midden). Een scène die op tekst lijkt telt niet meer (`letterRows`),
    en muziek die in andere afleveringen terugkomt wint als het beeld een andere plek aanwijst (`audioWins`). Ook afleveringen
    nemen een opgemaakt stuk vóór de gewone kaarten mee (`creditsLeadIn`).
  - **Lange aftiteling**: speelt hij al aan het begin van het gelezen eindstuk, dan leest de server verder terug (hooguit 15
    minuten; `widenCredits`, `readVisualCredits`).
  - **Intro**: alle gedeelde stukken wegen, niet het langste (`joinPieces`, `pickIntro`); een sponsor vooraan verdringt de intro
    niet meer; titelkaart vanaf 6 s als minstens de helft van de vergeleken afleveringen hem heeft. Klinkt de intro elke keer
    anders, dan zoekt hij dezelfde reeks beelden (`pictureIntro`, alleen keyframes, minstens 5 verschillende beelden).
  - **Recap**: ook na een lange openingsscène (tot 5 minuten, alleen bij duidelijke fragmenten), einde strakker.
  - `DETECTION_VERSION` 7, `EXTRAS_VERSION` 3, `MOVIE_DETECTION_VERSION` 3: alles wordt één keer opnieuw bekeken (het geluid niet
    opnieuw gelezen, behalve bij lange aftiteling).
  - Gemeten op 15 echte, vrije afleveringen van 4 oude series: aftiteling 14 goed, 1 gemist, 0 fout (was 11, 1, 3); intro 12
    gevonden (was 9; twee stoppen nog 7 tot 13 s te vroeg), 2 gemist; recap 2 van 2.
  - **Nog niet**: een intro die elke keer anders klinkt én weinig verschillende beelden heeft; een recap uit een aflevering die niet
    op de server staat; één losse aflevering zonder hoofdstukken; namen duidelijk naast het midden. Intro op beeld is alleen
    nagebootst getest (echte beelden, zelf gemonteerd), niet op een echte serie met wisselende muziek. De aflevering van de
    screenshot is op de server te bevestigen. Na de release: de server bijwerken.
- **Versie 0.20.60** (24 dec, branch `claude/dazzling-einstein-c1hf7k`; PR #256 gemerged 25 dec, "Merge als alles groen is", alle checks groen; release compleet; eigenaar 26 dec: alles bijgewerkt, ook de app): audiosporen op de tv met taal en kanalen
  vooraan. Eigenaar (24 dec, screenshot van het audiomenu op de website, "Tamil 5.1 · Hindi 5.1 · English 5.1"): "Dit moet ook op
  de tv nu staat alleen de filenaam er en dat is niet duidelijk". App (telefoon en tv), server en tv-speler van de Chromecast.
  - Oorzaak: app en server zetten de titel van het spoor in het bestand (vaak de naam van de release) vóór de taal en lieten de
    taal dan weg. Nu `audioTrackLine` (`app/src/lib/audioTrack.ts`): "Tamil 5.1", met titel en codec kleiner erachter; onbekende
    taal: de titel. Chromecast-speler: `/api/cast/tv` geeft `label` en `note` apart, de tv zet `note` kleiner eronder.
  - Daarbij gevonden: de JavaScript-engine van de app (Hermes) kent geen taalnamen (`Intl.DisplayNames` ontbreekt; nagekeken in
    de bibliotheek die in de APK zit), dus de talenlijsten van de app (Account, ondertitels zoeken) toonden codes ("NL",
    "PT-BR"). Nu een eigen lijst, Engels en Nederlands (`languageNames.ts`), dezelfde namen als op de website. De tests zagen
    het niet omdat Node ze wel heeft. De server noemt talen buiten zijn korte lijst nu ook bij naam ("TAM" → "Tamil").
  - Niet aangepast: Safari op de website, die een eigen lijst met sporen heeft, toont nog de titel uit het bestand.
  - Op de tv te bekijken. Backend 969, frontend 620, cloud 267, app 623 tests; typechecks, lint (0 fouten) en de Android-bundel
    slagen. Versie in alle `package.json`'s, `app/app.json` (versionCode 20060) en beide lockfiles. Na de release:
    accountservice, server en app bijwerken.
- **Versie 0.20.59** (23 dec, branch `claude/dazzling-einstein-c1hf7k`; PR #255 gemerged 23 dec, "Merge
  als alles groen is", alle checks groen; release compleet): een update van vidalune.com gooit niemand
  er meer uit. Eigenaar (23 dec): "We moeten eigenlijk kijken dat niemand hun verbinding verliest als ik de cloud server
  update"; na het onderzoek en zijn idee om eerst lokaal op te slaan: "Bouw 0.20.59". Server, website, accountservice en app
  veranderen; bevat ook de reservebronnen van PR #254 (eerste release die ze gebruikt).
  - **Wat er misging** (nagebootst: echte accountservice en server, een proxy als Nginx, een browser met een lopende film; 17 s
    weg, film gestopt, inlogscherm): `app.close()` wachtte op de tunnels, dus Docker brak hem na 10 s af; zonder tunnel gaf
    app.vidalune.com 401 en de website las dat als uitgelogd; de server kwam met steeds langere pauzes terug; een tabblad van
    vóór de update miste zijn oude bestanden ("Er ging iets mis").
  - **Accountservice**: sluit eerst de tunnels (`preClose`), stopt in 0,1 s. Is een server net weg (hooguit 90 s, of gemeld in
    het kwartier vóór een herstart), dan wachten verzoeken hooguit 10 s op zijn tunnel (`Relay.ready`); daarna 502 `offline`,
    nooit 401. Een ontbrekend script geeft 404 in plaats van de pagina (ook de server zelf).
  - **Server**: een tunnel die wegviel wordt twee minuten lang ongeveer elke seconde opnieuw geprobeerd. `/api/server/info` geeft
    `id` (vast, zegt verder niets). `/api/progress` neemt `ageSec`: een plek van eerder overschrijft nooit een nieuwere.
  - **Website**: 502/503/504 van een proxy of de relay is "even weg" (`isUnreachable`), geen fout: ongeveer 20 s opnieuw
    proberen, na 2 s een kleine melding ("Verbinding even kwijt…", niet over de speler), daarna laadt vanzelf wat mislukte.
    Een oud tabblad laadt zichzelf één keer opnieuw (`pageFile`). De pagina "Vidalune is niet bereikbaar" komt nu ook bij een
    502 van de proxy en gaat vanzelf verder; `offline.js` (knop, Nederlandse tekst) staat nu ook in de cache.
  - **App (telefoon en tv)**: zelfde herkenning; de speler wacht bij het openen op de server in plaats van een fout te tonen; de
    balk pas na 2 s.
  - **Plek in de film op het toestel bewaren** (idee eigenaar; `pendingProgress.ts`, zelfde bestand in website en app): lukt
    versturen niet, dan bewaard per server en profiel (hooguit 12 titels, 30 dagen) en later verstuurd.
  - Nagemeten met dezelfde nabootsing: 4,2 s weg waarvan 3 s nagebootste containerwissel; film speelt door, niemand uitgelogd,
    plek komt na sluiten alsnog aan. Ook de eerste update (server en website nog 0.20.58) houdt de film aan, maar duurt nog 17 s.
  - Niet: helemaal zonder gat (twee containers naast elkaar), en een knop die je precies in die seconden indrukt geeft nog een
    foutmelding. De schermen van de app hebben geen testomgeving: op telefoon en tv te bekijken.
  - Backend 967, frontend 620, cloud 267, app 617 tests; typechecks, lint (0 fouten) en de Android-bundel slagen. Versie in alle
    `package.json`'s, `app/app.json` (versionCode 20059) en beide lockfiles; README's bijgewerkt. Na de release: eerst de
    accountservice, dan server en app.
- **Versie 0.20.58** (23 dec, branch `claude/dazzling-einstein-c1hf7k`; PR aangemaakt 23 dec op verzoek van de eigenaar, "Maak de PR"; PR #253 gemerged 23 dec, "Merge als alles groen is", alle checks groen; release compleet na één herstart, zie onder): Dolby ongewijzigd doorgeven. Eigenaar (23 dec): "Hoe wordt audio
  uitgezonden? Is bijvoorbeeld 5.1 surround ook echt surround"; na de uitleg en het voorstel: "Ja als dat de audio nog beter maakt".
  Tot nu toe werd Dolby (AC3, E-AC3) altijd omgezet zodra een bestand omgepakt werd, ook als het apparaat het aankan. Server,
  website, app en accountservice (tv-speler) veranderen.
  - **Server**: Dolby wordt gekopieerd in remux en HLS (ook bij omgezette video op volle grootte) als het apparaat het meldt
    (`DOLBY_AUDIO` in `remux.ts`), los van de keuze Stereo/Surround; die geldt alleen voor omgezet geluid. Niet bij Stemmen
    versterken/Nachtstand en niet bij een lagere kwaliteit (`passDolby: false`). FFmpeg weigert Dolby in de live stream zonder
    `delay_moov`, en dat verschuift de tijden zonder `-use_editlist 0`; allebei staan alleen aan bij Dolby.
  - **Casten**: `/api/cast/session` geeft naast het omgezette geluid ook `dolby` (adres en codec). Een Chromecast geeft Dolby door
    aan de tv of soundbar; alleen de tv weet of dat kan. De tv-speler vraagt het (`canDisplayType`, `cloud/web/cast/dolby.js`) en
    kiest zelf. Speelt het toch niet, dan laadt hij dezelfde titel op dezelfde plek met AAC, en probeert hij Dolby een week niet
    meer op die tv. Oude accountservice of oude server: zoals voorheen AAC stereo.
  - **App (telefoon en tv)**: vraagt ook wat de tv, soundbar of receiver achter het apparaat aankan (AC3, E-AC3, DTS, TrueHD;
    `passthrough` in `modules/vidalune-codecs`, met de bibliotheek van de speler zelf) en krijgt die sporen dan ongewijzigd.
    Voorheen telden alleen de eigen decoders van het apparaat. Heeft een spoor meer kanalen dan de soundbar aankan, dan toch
    omzetten (anders beeld zonder geluid). Een andere afspeelsnelheid zet het geluid om voor de rest van de titel (ongewijzigd
    geluid kan niet sneller).
  - **Website**: speelt een browser Dolby toch niet, dan één keer opnieuw met omgezet geluid (`withoutDolby`).
  - Niet aangepast: een MP4 met Dolby die direct gecast wordt (ging altijd al ongewijzigd, zonder vangnet), kopieën van de
    optimizer (AAC stereo), en DTS naar Dolby omzetten voor een soundbar zonder DTS (kan later: beter dan AAC via optisch/ARC).
  - Getest: echte FFmpeg (AC3 en E-AC3, kopiëren en omgezette video, spoelen, tijden gelijk aan AAC), de tv-speler in Chromium met
    een nagebootste Chromecast (7 situaties), de Kotlin-code met een echte compiler (Android 14-klassen, media3 en Expo
    nagebootst). **Niet op een echte tv, soundbar of Chromecast**: door de eigenaar te bevestigen (film met Dolby: toont de
    soundbar "Dolby"; casten vanaf de website; andere afspeelsnelheid).
    Backend 963, frontend 602, cloud 262, app 608 tests; typechecks, lint (0 fouten) en de Android-bundel slagen. Versie in alle
    `package.json`'s, `app/app.json` (versionCode 20058) en beide lockfiles; README bijgewerkt. Kotlin wordt pas bij de release echt
    gebouwd. Na de release: accountservice, server en app bijwerken.
  - Release `v0.20.58` (eigenaar 23 dec: "Het is niet goed gegaan"): de Debian-test op Ubuntu begon niet, omdat Amazon ECR de
    test-image weigerde ("Data limit exceeded", niet onze code); daardoor geen `.deb`'s en geen accountservice-image. Mislukte
    stappen opnieuw gestart: compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`, accountservice-image). De Kotlin-code is echt
    gebouwd. Op 16 dec weigerde Docker Hub ook al. Reservebron ingebouwd (zie hieronder).
- **Reservebron voor de Debian-test** (eigenaar 23 dec: "Bouw reservebron in"; branch `claude/dazzling-einstein-c1hf7k`, geen
  eigen versie: alleen de releasebouw verandert; PR #254 gemerged 23 dec ("Merge als alles groen is"; alle checks groen), zonder
  versienummer, dus de merge maakt geen release; de release van 0.20.59 gebruikt het als eerste). `.github/scripts/pull-image.sh`
  haalt de test-image bij Amazon ECR, anders bij Google (`mirror.gcr.io`), anders bij Docker Hub, drie rondes (na 15 en 45 s
  opnieuw). Ook de emulatie voor de arm64-test (kwam altijd van Docker Hub) heeft nu Google als reserve. Getest met een
  eigen Docker: alle bronnen geven dezelfde image, een weigerend register, alles weigert (stap faalt met een duidelijke fout).
  Echt gedraaid op GitHub (23 dec, op de branch, niets uitgebracht): alle drie de tests groen; Amazon gaf de images nu gewoon,
  dus het overstappen zelf is alleen nagebootst.
- **Reservebron voor de Docker-images zelf** (eigenaar 23 dec: "Ook de basisimage"; zelfde branch en PR). Een
  Docker-build haalde vier dingen alleen van Docker Hub: de basisimage `node:22`, de Dockerfile-uitbreiding, de bouwer
  (BuildKit) en de arm64-emulatie. Nu één gedeelde stap (`.github/actions/docker-builder`) voor `docker-build.yml`,
  `cloud-image.yml` en `ci.yml`: bouwer en emulatie via `pull-image.sh` (Docker Hub, anders Google), basisimage en uitbreiding
  via spiegels in BuildKit (Google, dan Amazon ECR, dan Docker Hub zelf). Nagebootst met een eigen Docker en een proxy die
  registers weigert, build voor amd64 en arm64: alles werkt, Docker Hub weigert, Google weigert (alle drie slagen); alles
  weigert (stopt met een duidelijke fout). Publiceren gaat nooit naar een spiegel (getest met twee lokale registers). Op
  GitHub geslaagd in de checks van PR #254 (amd64); arm64 en publiceren geslaagd op `main` na de merge.
- **0.20.57 uitgebracht**: PR #252 gemerged 23 dec ("Merge als alles groen is"; alle checks groen). Release `v0.20.57`
  compleet (beide `.deb`'s, `setup.exe`; APK en `.aab` van 0.20.56, de app is niet veranderd). Bevestigd door de eigenaar
  (23 dec, screenshot van *The Trials of Karen Read*): "Hij heeft ze aangemaakt en dit is ook wel mooier".
  - Op zijn screenshot te zien: de afleveringen hebben ingebakken zwarte balken (breedbeeld), en die staan ook op het
    beeld. Wegsnijden voorgesteld; besluit eigenaar (23 dec): "Nee dat is niet nodig". Niet opnieuw voorstellen.
- **Versie 0.20.57** (23 dec, branch `claude/dazzling-einstein-c1hf7k`; PR aangemaakt 23 dec op verzoek van de eigenaar, "Maak de
  PR"; hij merget zelf): een plaatje uit de aflevering zelf als TMDB er geen heeft. Eigenaar (23 dec, screenshot van *The Trials of Karen Read*): "bijna elke serie op te halen is maar nu laad
  hij dit niet in"; na het voorstel "Bouw 0.20.57". Nagekeken op themoviedb.org (serie 340615): alle drie de afleveringen
  hebben daar geen plaatje; laden was dus niet stuk. Alleen de server verandert; website en de bestaande app (telefoon en
  tv) vragen het beeld op via dezelfde route als andere plaatjes, dus geen nieuwe app nodig.
  - `services/episode-stills.ts`: `stillPath` is dan `/episode-<bestand>-<versie>.jpg` (niet in de database, dus TMDB gaat
    vanzelf voor zodra daar een plaatje is). `/api/images/:size/:file` herkent die naam, controleert de toegang
    (bibliotheek, kinderprofiel) en maakt het beeld bij de eerste keer: keyframe op 15 % van de aflevering, anders 25, 35,
    50 of 65 % als het zwart, wit of leeg is. Twee maten (500 en 1280) in `data/cache/stills/`, één tegelijk met lagere
    prioriteit; HDR met tone mapping. Lukt het niet, dan het gekleurde vlak en na een uur opnieuw. Na een scan gaan
    beelden van vervangen of verdwenen bestanden weg.
  - Waar: afleveringenlijst, "Volgende aflevering" (ook de tv-speler van de Chromecast). Verder kijken en Zoeken houden de
    achtergrond van de serie en nemen het beeld alleen als die er ook niet is.
  - Niet: afleveringen die nog niet op de server staan, en ingebakken zwarte balken worden niet weggesneden.
  - Gemeten met nagemaakte bestanden: 0,1 tot 0,6 s per aflevering (1080p, dvd-formaat in MPEG-TS, 4K HDR); in een browser
    bekeken. Op de NAS van de eigenaar bevestigd (23 dec). Tests: `episode-stills.test.ts` (9, echte FFmpeg).
- **0.20.56 uitgebracht**: PR #251 (met #250) gemerged 22 dec ("Merge als alles groen is"; alle checks groen). Eigenaar
  (22 dec): alles bijgewerkt, de app wacht op goedkeuring van Google. Release `v0.20.56` compleet (APK, `.aab`, beide
  `.deb`'s, `setup.exe`).
- **Versie 0.20.56** (22 dec, eigenaar: "Neem de openstaande PR mee"; branch `claude/request-tvdb-progress`): #247, #248 en #249
  (al op `main`, nog niet uitgebracht), de voortgang van series zonder TVDB-ID, de opruimfixes en `handoff.md` van #250.
  Versie in alle `package.json`'s, `app/app.json` (versionCode 20056) en beide lockfiles. Server, website, accountservice en
  app veranderen. Release `v0.20.55` was compleet. Na de release: accountservice, server en app bijwerken.
- **Opruimrisico opgelost** (22 dec, eigenaar: "Los alles op"; branch `claude/request-tvdb-progress`, nog geen versie en geen
  PR; server, website en app). Nummers zoals in het onderzoek hieronder:
  - 1, 2, 3 (`whyNot` in `cleanup.ts`): vlak voor het wissen kijkt Opschonen naar de schijf. Andere grootte of tijd dan bij de
    laatste scan: niet wissen, eerst opnieuw scannen (een geplande verwijdering wordt dan opnieuw gepland). Een link, of
    hetzelfde bestand onder een ander pad (zelfde inode, grootte en tijd; ook een hardlink): niet wissen. Voorgesteld als
    extra versie maar geen andere versie meer op de schijf: niet wissen. Een titel verwijderen via het ⋯-menu blijft zonder
    deze controles, maar wist van een link alleen de link.
  - 4 (`partKey` in `parser.ts`): cd1/cd2 en een dubbele aflevering naast een enkele tellen niet meer als versies.
  - 5: een bestand dat er nu niet is, telt bij Opschonen nooit als verwijderd; bij een titel alleen als de schijf er is.
  - 6 (`emptied-folders.ts`, ook muziek): een map onder de bibliotheek die er nog is maar leeg is, en waar meer dan één titel
    in stond: titels blijven, status "leeg" met welke mappen (`libraries.last_scan_kept`, migratie
    `0047_library_kept_files`), en Beheer > Bibliotheken (website en app) vraagt om bevestiging. Bevestigen geldt alleen
    voor de getoonde mappen. Verhuisde titels en één verwijderde film of seizoen gaan gewoon zoals voorheen.
  - Niet gedekt: een submap die helemaal verdwijnt (zoals een USB-schijf onder `/media/<naam>`), een weggevallen schijf met maar
    één titel, en mergerfs (daar wordt geen map leeg).
  - Tests: `cleanup-safety.test.ts` (14) en een muziektest; 12 daarvan falen op de oude code. Het onderzoek met echte mounts
    herhaald: alles goed. Backend 947, frontend en app groen, typechecks, lint (4 bekende waarschuwingen). README bijgewerkt.
- **Opruimrisico onderzocht** (22 dec, op verzoek van de eigenaar: "Onderzoek opruimrisico"; daarna opgelost, zie hierboven). Alles
  hieronder echt nagebootst op `main` na #249, in een tijdelijke map (mount met `mount --bind`, daarna losgekoppeld).
  Verwijderen via Opschonen staat standaard uit; 1 t/m 5 kunnen dus alleen als de beheerder het aanzet. 6 kan altijd.
  1. **Vervangen bestand wordt gewist** (`deleteFiles`, `cleanup.ts`): er wordt niet gekeken of het bestand op schijf nog
     het bestand uit de database is (grootte, tijd). Een nieuwe versie onder dezelfde naam die na de laatste scan kwam,
     gaat weg; via een eigen regel met geplande verwijdering ook vanzelf.
  2. **Laatste exemplaar weg**: "Er is een andere versie" komt uit de database. Is de betere versie intussen van de schijf
     verdwenen, dan wist Opschonen ook de overgebleven versie.
  3. **Zelfde bestand telt als dubbel**: een symlink in de bibliotheek, of dezelfde map twee keer gekoppeld in twee
     bibliotheken. `resolveMediaPath` geeft het echte pad, dus het echte (enige) bestand wordt gewist.
  4. **Geen dubbele, wel voorgesteld**: een film in twee delen (cd1/cd2) en een dubbele aflevering (S01E01E02 naast S01E01).
  5. **Zegt "verwijderd" terwijl het bestand er nog is**: is de schijf even weg, dan ziet `alreadyGone` dat als al
     verwijderd; het auditlogboek klopt dan niet. Het bestand zelf blijft staan.
  6. **Weggevallen schijf in een submap** (`scanner.ts`, ook `music-scanner.ts`): alleen een helemaal lege bibliotheek wordt
     beschermd. Valt één gekoppelde submap weg, dan verdwijnen die titels bij de volgende scan (standaard elke 6 uur) en
     meldt de scan "ok". Bestanden blijven. Na terugkomst zijn de titels en de kijkvoortgang (90 dagen) er weer; weg
     zijn: koppeling met de hand hersteld, aftiteling met de hand, "bewaren" in Opschonen en de datum van toevoegen
     (alles heet weer "Nieuw").
  Voorstel: bij 1 grootte en tijd vergelijken en anders niet wissen maar scannen; bij 2 en 3 vlak voor het wissen
  controleren dat er echt een ander bestand (device en inode) blijft; een symlink nooit volgen; delen en dubbele
  afleveringen niet als dubbel tellen; bij 5 en 6 een map die er nog is maar leeg is als "schijf weg" behandelen: titels
  houden en in Beheer > Bibliotheken laten bevestigen, zoals nu bij een lege bibliotheek.
- **Voortgang bij een serie zonder TVDB-ID** (22 dec, op verzoek van de eigenaar: "Los voortgang op"; branch
  `claude/request-tvdb-progress`, nog geen versie en geen PR). TMDB kent het TVDB-ID van sommige series niet (*The Trials
  of Karen Read*). Aanvragen lukte sinds #247 via TheTVDB of Sonarr, maar het gevonden ID werd niet bewaard en de voortgang
  vroeg alleen TMDB; gaf Sonarr zelf geen TMDB-ID mee, dan bleef de voortgang leeg. Nu staat het ID bij de aanvraag
  (`seerr_requests.tvdb_id`, migratie `0046_request_tvdb_id`) en volgt `downloadOf` daarmee. Een aanvraag van vóór deze
  wijziging of overgenomen uit Seerr zoekt het ID één keer op dezelfde manier en bewaart het; niet gevonden: na een uur
  opnieuw. Alleen de server. Twee tests in `requests-vidalune.test.ts` falen op de oude code; backend 932 tests, typecheck
  en lint slagen. Met een echte Sonarr te bevestigen. Zelfde gat, niet aangepast: wat op de seriepagina staat over nog
  komende afleveringen, de link naar Sonarr, verwijderen in Sonarr en Bazarr zoeken een serie op `shows.tvdb_id`, dat
  alleen van TMDB komt.
- Beheer → Metadata toont TheTVDB alleen als de gekoppelde server beschikbaarheid via het Control Center meldt. Bestaande lokale sleutels blijven bewaard.
- Branch fix/music-request-continuity: gelijktijdige streamverzoeken delen één controle bij de accountdienst. Na uitval geldt de bestaande wachttijd van twee minuten. Ontkoppelen stopt timers en relay en negeert late antwoorden van de oude koppeling.
- Branch fix/music-request-continuity: weekback-up wacht tot het ingestelde uur, Android meldt mislukte aanvragen ook bij seizoenskeuze, de webspeler behoudt de gekozen tijd als een late keyframe-opvraag mislukt.
- Onderzoek muziek via app.vidalune.com: de balk was buiten Muziek verborgen. Op aanvraagpagina’s blijft hij zichtbaar. Bij een netwerkfout probeert de speler eenmaal met een nieuw afspeeladres te hervatten. Het verband tussen de mislukte aanvraag en de geluidsuitval is nog niet live vastgesteld.
- PR #247: Beheer → Metadata kiest per bron een eigen sleutel of Vidalune. TheTVDB staat standaard uit en vult ontbrekende serie-ID’s aan vóór de Sonarr-zoekopdracht. Gedeelde TVDB-toegang vereist een geschikte sleutel in het Control Center.
- In voorbereiding: bij ontbrekend TVDB-ID zoekt Vidalune via Sonarr op titel en jaar. Web toont mislukte aanvragen als fout. Muziekonderbreking nog niet gereproduceerd.

- **Nu open (22 okt, na 0.19.85):**
  1. Eigenaar: accountservice bijwerken (`docker compose pull && docker compose up -d`), de app op de tv bijwerken via de
     interne test; vóór Cast Connect werkt: in de Cast Developer Console bij app-ID `920BF057` de Android TV-ontvanger
     `com.vidalune.app` toevoegen; in de Play Console de vormfactor Android TV aanzetten (banner 1280 × 720 gemaakt) en
     tv-screenshots (1920 × 1080) uploaden. Screenshots gemaakt 22 okt met adb (draadloze foutopsporing) op het
     demo-account met vrije Blender-films: start, films, detail, inloggen (Nederlands; Engelse set alleen als Google
     erom vraagt). Speler weggelaten: de videolaag komt zwart op een screenshot; eigenaar: niet belangrijk. Na de overstap
     naar de gesloten test wilde de Play Store de app niet meer op de tv installeren; waarschijnlijk wacht de gesloten
     test op Google's tv-beoordeling (de interne test heeft die niet nodig).
  2. 0.19.85 testen (eigenaar): menu bovenaan en de nieuwe tv-speler, na Terug uit een film weer bewegen met de pijltjes,
     titel wisselen tijdens casten (geen 2100 meer); casten vanaf telefoon en website naar de Chromecast met Google TV opent de Vidalune-app
     (hervatpunt, ondertitel, audio; pauze/spoelen/ondertitel vanaf de telefoon); zonder app de webspeler met
     onthouden ondertitel en hervatpunt.
  Eigenaar (22 okt): "De chromecast app is getest, ik heb gekeken naar de focus-rand etc" (tv-app tot en met 0.19.89, geen
  fouten gemeld). Foutcode 2100 niet meer getest ("omdat we nu de chromecast app hebben"); de fix zit op de server en
  geldt ook voor wie zonder app cast en voor wisselen in de tv-app. Nog navragen: Cast Connect en intro overslaan.
  3. 0.19.84 testen op de Chromecast met Google TV (eigenaar): inloggen met de QR-code, met de pijltjes een titel
     openen, afspelen, spoelen, ondertitels/audio, een serie tot de aftiteling, Terug.
  4. Overige tests (eigenaar): app-schermen (seizoenenknop, audiospoor, uitloggen, wachtwoord), Windows-installer op een
     echte pc, ondertitels na verder kijken tijdens een transcode.
- Gebouwd op verzoek van de eigenaar: verbeterde cast-ondertitelstijl voor web en Android, met tv-default, live aanpassing/preview en accountopslag met lokale terugval. Bestaande stijlen blijven behouden; de standaard Cast-receiver bepaalt positie, marges, regelhoogte en regelbreedte. Geen nieuwe releaseversie gekozen; eerst afronding van 0.19.46 bevestigen.
- Cast-stijl lokaal gecontroleerd: 304 webtests, 148 apptests en 51 gerichte backendtests slagen; web/backend/app-typechecks en web-productiebuild slagen. Gewijzigde webcode heeft geen lintfouten (drie bestaande player-hookwaarschuwingen); app-TypeScript-lint slaagt. Echte Chromecast/telefoon en volledige film op de NAS blijven te testen; browsertool was niet beschikbaar.
- Aanvullende review: castovername blijft werken wanneer stijltoepassing mislukt; app-saves worden over afleveringswissels heen geserialiseerd en gebruiken na herverbinden de actuele API. Regressies toegevoegd; read-only vervolgcontrole vindt geen significante problemen. Automatische review kon niet starten door ontbrekend model; CodeQL-analyse technisch mislukt, dus geen geldige securityuitslag.
- PR #131 follow-up: web meldt nu mislukte ondertitelstijl-accountopslag; de lokale keuze blijft behouden. Gerichte webtests (6) en typecheck slagen.
- Repo-review en fixronde (10 okt, op verzoek van de eigenaar, nog geen versie gekozen): ondertitels liepen na
  vooruitspoelen verschoven bij live remux/transcode van bestanden waarvan de tijdstempels niet bij 0 beginnen
  (MPEG-TS-opnames). `seekLanding` (`backend/src/playback/remux.ts`) telt nu vanaf het begin van het bestand
  (`-start_at_zero`, net als HLS en de uitgepakte ondertitels) en geeft ook een landing na het doel door
  (MPEG-TS spoelt op bytes). Geldt voor web, app en casten. Regressietest met echte FFmpeg vergelijkt het
  eerste frame van de remuxstream met het frame op de landing (MPEG-TS en MKV met B-frames); faalt op de oude
  code. App-lockfile: alleen `shell-quote` (kritiek) en `source-map-js` bijgewerkt; de overige app-advisories
  zitten in Expo-tooling en vragen een major upgrade; `node-forge` (via `acme-client`) heeft geen gepatchte
  versie. Backend 555 tests, app 148 tests, backend-typecheck en lint slagen. Bewust niet gedaan: `Player.tsx`
  opsplitsen (eerst de spinner-bug op echte hardware reproduceren) en Docker-adressen in `localEndpoints`
  (vraagt eerst een besluit over herkenning).
- Volledige automatische controle (11 okt, op de branch met de ondertitelfix): backend 555, frontend 305,
  cloud 125 en app 148 tests slagen; alle vijf typechecks en de productiebuilds slagen; lint 0 fouten en
  vier bestaande hookwaarschuwingen (`Genres.tsx`, `Player.tsx`), nagekeken: geen bug, de gebruikte velden
  staan in de afhankelijkheden. Alle plekken die doel minus landing rekenen (web, app, casten) begrenzen op
  0, dus een landing na het doel geeft geen negatieve tijd. Geen garantie op foutloosheid; een volledige
  handmatige review van alle code en tests op echte hardware zijn niet gedaan.
- **Bugaudit 11 okt** (workflow: 5 zoekers per gebied, elke vondst door een skeptische controleur getoetst;
  alleen lezen). 15 bevestigd. Op verzoek van de eigenaar ("los op wat het belangrijkste is") opgelost:
  1, 2, 3 en 5, elk met een regressietest die op de oude code faalt. Daarbij gevonden en opgelost: een
  HLS-run die halverwege opnieuw start, schreef tijden vanaf 0 terwijl de speler de init van de eerste run
  houdt (elke ver-spoelactie met HLS, ook op de Chromecast); nu `-hls_segment_options
  movflags=+frag_discont` (FFmpeg 6.1 hier getest; bevestigen met 5.1 in Docker/.deb). De oude test leek
  een herstart te dekken maar kreeg het stuk uit de eerste run. Bug 8 wacht op een besluit van de
  eigenaar (geen e-mailverificatie: aanmelden voor beheeradressen blokkeren, een setupcode, of eerst
  controleren dat alle beheeradressen al een account hebben). Eigenaar (11 okt): `ADMIN_EMAILS` en
  `CEO_EMAILS` bevatten hetzelfde adres, waarmee hij het CEO-paneel gebruikt; dat account bestaat dus en
  er is nu geen risico. Besluit: nu niets bouwen; bij het e-mailsysteem verificatie toevoegen. Let op bij
  een nieuw beheeradres: eerst zelf het account aanmaken, daarna pas in de env zetten. Zelfde gat zonder
  beheerrechten: een account dat de CEO aanmaakt (nog zonder wachtwoord) kan iedereen met dat adres
  claimen via aanmelden, inclusief de gegeven toegang; ook dit oplossen met e-mailverificatie. Bug 2: de cast-hook (`fileId`, nieuwe
  sessie per bestand) is getest; de koppeling in `Player.tsx` (tv laadt de nieuwe aflevering, browser
  speelt niet mee, geen opslag of aftellen met de oude tv-positie) heeft nog geen eigen test en moet op
  een echte Chromecast worden bevestigd. Backend 557, frontend 306, cloud 126 tests slagen.
  - Nacht 11 okt, op verzoek van de eigenaar ("fix alle bugs"): ook 4, 6, 7, 9, 10, 11, 12, 13, 14 en 15
    opgelost (8 bewust niet, zie besluit). Elk met een regressietest die op de oude code faalt, behalve 9
    en 12: die zitten in het React Native-afspeelscherm van de app, waar geen testomgeving voor is; op een
    telefoon testen (titel openen en zonder afspelen sluiten: hervatpunt blijft; snel twee keer spoelen bij
    een remux-titel: de laatste positie wint). Bug 4 kreeg een testbare hulpmodule
    (`app/src/lib/storedSession.ts`). Bug 13: het record van de andere adresfamilie blijft staan tot die
    familie een dag niet gemeld is (bijgehouden in het geheugen van de accountservice; na een herstart telt
    de dag opnieuw). Bug 14: een start of einde van toegang wordt toegepast als die ná de laatste
    planwijziging van het account valt, ongeacht hoe lang de dienst plat lag. Eindcontrole: backend 559,
    frontend 308, cloud 128 en app 150 tests slagen; alle typechecks en productiebuilds slagen; lint 0
    fouten (de vier bekende waarschuwingen).
  - Hoog: (1) `backend/src/playback/hls.ts:348` opgeruimde HLS-stukken komen via `read()` terug in `done`,
    terugspoelen geeft dan 500 (ENOENT); met echte FFmpeg gereproduceerd. (2) `frontend/src/pages/Player.tsx:621`
    volgende aflevering tijdens casten: tv blijft op de oude, browser speelt de nieuwe met geluid, en de
    tv-positie wordt bij de nieuwe aflevering opgeslagen. (3) `cloud/src/relay.ts:202` een gekoppelde server
    kan met een ongeldige statuscode in een responseframe de hele accountservice laten crashen
    (`writeHead` gooit buiten try/catch). (4) `app/src/app/cloud.tsx:104` aanmelden via het Vidalune-account
    gebruikt een verouderde sessie, waardoor de nieuwe server wordt overschreven of gewist.
  - Middel: (5) `backend/src/services/scanner.ts:80` een tijdelijk onleesbare submap (NAS-fout) telt als leeg:
    titels en hun geoptimaliseerde kopieën worden verwijderd. (6) `backend/src/playback/remux.ts:286`
    conversielimiet telt HLS-conversies niet mee; daarna krijgt de eerste kijker een 503 midden in de film.
    (7) `Player.tsx:386` keyframe-opvraag op de website negeert de geoptimaliseerde kopie, dus klok en
    ondertitels verschuiven. (8) `cloud/src/app.ts:439` niet-geregistreerde `ADMIN_EMAILS`/`CEO_EMAILS`-adressen
    kan iedereen via aanmelden claimen. (9) `app/.../play/[kind]/[id].tsx:561` openen van een hervatbare
    remux-/relaytitel slaat direct positie 0 op en wist het hervatpunt. (10) `cloud/src/relay.ts:261`
    procent-gecodeerde mediapaden omzeilen de regel dat video nooit via relay/app.vidalune.com gaat.
  - Laag: (11) `frontend/src/lib/cast.ts:322` en (12) `app/.../[id].tsx:224` gelijktijdige spoelacties kunnen
    in de verkeerde volgorde eindigen. (13) `cloud/src/cloudflare-dns.ts:126` DNS houdt maar één adresfamilie
    (A of AAAA) en wisselt mee met de heartbeat. (14) `cloud/src/ceo.ts:1165` geplande toegang wordt niet
    toegepast als de dienst bij de start langer dan 10 minuten plat lag. (15) `backend/src/app.ts:360` een
    playback-JWT voor het ene bestand opent ook een externe ondertitel van een ander bestand bij een
    id-botsing tussen twee tabellen.

- **Schijf vervangen of leeggemaakt** (must fix van de eigenaar, 11 okt; gebouwd): een lege bibliotheekmap
  met bekende bestanden liet de oude titels voor altijd staan, omdat een lege nieuwe schijf er voor de
  scanner hetzelfde uitziet als een niet-gekoppelde schijf (in Docker is de map in beide gevallen een
  mount). Automatisch wissen is daarom niet veilig. Nu: de scan houdt de titels, zet de bibliotheek op status
  `empty` ("N files kept") en Beheer > Bibliotheken toont dat met de knop "Titels verwijderen"; na
  bevestiging scant hij met `confirmEmpty` en verwijdert de verdwenen titels (kijkgeschiedenis 90 dagen
  bewaard via de bestaande retire-logica). Alleen beheerder, Zod, auditlog, Engels en Nederlands. Tests:
  backend (vasthouden, bevestigen, alleen beheerder) en frontend (melding, bevestigen, verzoek). Backend 560
  en frontend 309 tests slagen.
- **Aanvraagknop blijft staan na aanvragen** (gemeld door de eigenaar 11 okt; opgelost op de branch, nog
  geen versie): bij een serie las `details()` in `backend/src/services/seerr.ts` alleen de seizoenstatus van
  de titel (`mediaInfo.seasons`). Seerr zet een seizoen daar pas na goedkeuring in; zolang een aanvraag
  wacht, staat het seizoen alleen in die aanvraag (`mediaInfo.requests[].seasons`). Daardoor bleven alle
  seizoenen "open" en de knop zichtbaar, op web en in de app (die dezelfde status van de server krijgt). Nu
  telt ook de laatste aanvraag per seizoen mee (4K-aanvragen niet). De testnabootsing van Seerr gedroeg
  zich anders dan de echte en is gelijkgetrokken; de nieuwe test faalt op de oude code. Backend 560 tests
  slagen. Uitgebracht in 0.19.48.
- **Volgende versie is 0.20.0** (eigenaar 29 okt: "Vanaf nu gaan we over naar 0.20.0 bij de volgende update"). versionCode
  moet hoger dan 2001 (0.19.101). Eerst 2100 voorgesteld (eigenaar: "Oke"); bij het bouwen bleek dat `android.yml` de
  versionCode controleert met a×10000+b×100+c (0.20.0 = 2000, lager dan 2001). Die formule is nu a×1000000+b×1000+c:
  0.20.0 = **20000**, ruimte voor 999 patchversies per minor. Eigenaar heeft alles bijgewerkt naar 0.19.101; de app wacht
  op de goedkeuring van Google. Leervraag open: wat gaat er mis bij 2100 + patch voorbij 0.20.99 (antwoord: 0.20.100 en
  0.21.0 krijgen dezelfde code; daarom de nieuwe formule).
- **Play Store klaar** (eigenaar 5 dec: "De dingen in de playstore heb ik al gedaan"): vormfactor Android TV, tv-screenshots en
  het punt over de naam bij "App support" zijn door de eigenaar geregeld.
- Eigenaar (9 dec): "De tv schermen, pagina's etc zijn goed nu" (tv-versies tot en met 0.20.24 bekeken, geen fouten).
- Laatste release (gemerged): **0.20.34** (PR #223, bug-, opruim- en veiligheidsronde; gemerged 13 dec op verzoek van de eigenaar, alle checks groen; release compleet: APK, `.aab`, beide `.deb`'s, `setup.exe`). **0.20.35** (PR #224, schijfregel, filters van slimme collecties, profiel/map per aanvraag, aanvragen per uur per gebruiker; gemerged 13 dec). **0.20.36** (PR #225, afleveringen die nog niet binnen zijn, Chromecast thuis; gemerged 13 dec). **0.20.37** (PR #226, muziek stap 1; gemerged 14 dec). **0.20.38** (PR #227, betalen aan/uit voor vidalune.com; gemerged 14 dec). **0.20.39** (PR #228, geen emoji in de UI; gemerged 14 dec). **0.20.40** (PR #229, muziek stap 2: de app en koppelingen voor muziek; gemerged 14 dec op verzoek van de eigenaar). **0.20.41** (releasebuilds tegelijk). Daarvoor **0.20.33** (PR #222, geen onterechte fout bij verwijderen, bestandsnaam in de melding, afbeelding bij delen, Genres-menu op de telefoon; release compleet: APK, `.aab`, beide `.deb`'s, `setup.exe`). Daarvoor **0.20.32** (PR #221, kijkgeschiedenis uit Plex of Jellyfin, onleesbare aflevering; gemerged 12 dec op verzoek van de eigenaar, alle checks groen; release compleet: APK, `.aab`, beide `.deb`'s, `setup.exe`). Daarvoor **0.20.31** (PR #220, Sonarr/Radarr inklapbaar, posters in de wachtrij, leeftijdskeuring, geen Docker-adres; release compleet: APK, `.aab`, beide `.deb`'s, `setup.exe`). Daarvoor **0.20.30** (PR #219, Bazarr 1.6.2). Daarvoor **0.20.29** (PR #218, Bazarr: ondertitel verbeteren vanuit de speler; gemerged 12 dec op verzoek van de eigenaar, alle checks groen; release niet gevolgd). Daarvoor **0.20.28** (PR #217, vensters vanuit de bovenbalk, voortgang bij snel wisselen van kwaliteit, losse aflevering verwijderen, aftiteling van films met de hand, meer genres; gemerged 11 dec op verzoek van de eigenaar, alle checks groen). Daarvoor **0.20.27** (PR #216, teksten volgen wie aanvragen afhandelt, meldingen over aanvragen, reden bij afwijzen, anime in Sonarr; gemerged 9 dec op verzoek van de eigenaar, alle checks groen; eigenaar: alles bijgewerkt). Daarvoor **0.20.26** (PR #215, catalogus van TMDB en aanvragen via Sonarr/Radarr met Seerr als opvang; gemerged 9 dec op verzoek van de eigenaar, alle checks groen; release niet gevolgd). Daarvoor **0.20.25** (PR #214, aftellen zonder stops, datum van de volgende aflevering; gemerged 9 dec door de eigenaar; release niet gevolgd). Daarvoor **0.20.24** (PR #213, aftellen vloeiend, melding bij een nieuwe versie; gemerged 7 dec door de eigenaar; release compleet). Daarvoor **0.20.23** (PR #212, schaduw onder de tv-menubalk, filters inklappen, labels Nieuw, gezien per aflevering op de tv, knop op de seriepagina, film of serie verwijderen voor beheerders; gemerged 5 dec, alle checks groen; eigenaar 6 dec: release compleet). Daarvoor **0.20.22** (PR #211, gezien bij 90 %, aftiteling van films eerder, Kijk ook dit aan het einde van een film, geen lijnen onder de tv-menubalk; gemerged 5 dec op verzoek van de eigenaar, alle checks groen). Daarvoor **0.20.21** (PR #210, profielen: wie kijkt er, pincode, kinderprofiel met leeftijdskeuring; gemerged 5 dec op verzoek van de eigenaar, alle checks groen; eigenaar 5 dec: "Alles is geupdate"). Daarvoor **0.20.20** (PR #209, tv: kleinere kaart volgende aflevering zonder Skip credits eronder, bovenbalk zonder My list/Admin, persoonspagina schuift goed; gemerged 4 dec door de eigenaar; release compleet: APK, `.aab`, beide `.deb`'s en `setup.exe`; eigenaar 5 dec: "Alles is geupdate"). Daarvoor **0.20.19** (PR #208, aftiteling in de app en op de tv met klein beeld en de volgende aflevering; gemerged 3 dec op verzoek van de eigenaar, alle checks groen na één herstart van een servertest die op timing uitviel; release niet gevolgd). Daarvoor **0.20.18** (PR #207, kwaliteit kiezen, thuis via het eigen netwerk, aftiteling films, voorbeeldbeelden; gemerged 3 dec op verzoek van de eigenaar, alle checks groen; release niet gevolgd). Daarvoor **0.20.17** (PR #206, met 0.20.16). Daarvoor **0.20.15** (PR #205, direct adres na een Cloudflare-storing, hervatpunt van een ander apparaat, korte ondertitelnaam op de tv, één laadcirkel, gezien bij 95 % of de aftiteling en aftiteling van films; gemerged 28 nov door de eigenaar; release niet gevolgd). Daarvoor **0.20.14** (PR #204, tv-app terug naar Home na een half uur niet kijken; gemerged 26 nov op verzoek van de eigenaar, alle checks groen; release niet gevolgd). Daarvoor **0.20.13** (PR #203, Beheer op de telefoon deel 2 en weer verder na internetuitval; gemerged 26 nov op verzoek van de eigenaar, alle checks groen; release niet gevolgd). Daarvoor **0.20.12** (PR #202, Beheer op de telefoon deel 1 en laadmelding bij wissel van stream; gemerged 25 nov op verzoek van de eigenaar, alle checks groen; release niet gevolgd). Daarvoor **0.20.11** (PR #201, Account en pagina's op telefoon en tv, trailer in een venster, metadata-menu voor beheerders in de app, wifi niet verplicht; gemerged 24 nov op verzoek van de eigenaar ("Push de PR maar"), alle checks groen; release niet gevolgd). Daarvoor **0.20.10** (PR #200, speler gelijk aan de website op telefoon en tv, correctie bewaard voor alle ondertitels; gemerged 20 nov op verzoek van de eigenaar, alle checks groen). Daarvoor **0.20.9** (PR #199, ondertitel gelijk na spoelen bij een traag antwoord van de server; gemerged 19 nov op verzoek van de eigenaar, alle checks groen). Daarvoor **0.20.8** (PR #198, correctie van een opgehaalde ondertitel onthouden; gemerged 19 nov op verzoek van de eigenaar, alle checks groen). Daarvoor **0.20.7** (PR #197, lichter omzetten, encodertest, ondertitel van OpenSubtitles meteen; gemerged 17 nov op verzoek van de eigenaar, alle checks groen). Daarvoor **0.20.6** (PR #196, server openen vanaf vidalune.com nooit meer via het directe adres; gemerged 13 nov met toestemming van de eigenaar, alle checks groen). Daarvoor **0.20.5** (PR #195, sneller aanvoelen: app kiest een sneller adres, wachtrij in de relay, titel meteen, kleiner eerste script; gemerged 12 nov met toestemming van de eigenaar, alle checks groen; release gecontroleerd). Daarvoor **0.20.4** (PR #194, betere recapherkenning; gemerged 31 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd). Daarvoor **0.20.3** (PR #192, tv-speler, eigen ondertitelstijl op de tv, betere intro-herkenning, centrale correcties en de knop "Intro klopt niet"; gemerged 31 okt door de eigenaar; release na een opnieuw gestarte Android-build compleet). Daarvoor **0.20.2** (PR #191, ondertitel niet meer meteen "kon niet geladen worden", terug naar het tv-startscherm zonder schuiven, Terug-knop in de tv-speler; gemerged 30 okt door de eigenaar, alle checks groen; release gecontroleerd: APK en `.aab` (Android-run geslaagd), beide `.deb`'s, `setup.exe` en accountservice-image). Daarvoor **0.20.1** (PR #190, tv: omlaag in één beweging, opslag van de bibliotheek, overal dezelfde tekens; gemerged 29 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd: APK en `.aab` (Android-run met versionCode- en sleutelcontrole geslaagd, Kotlin-build geslaagd), beide `.deb`'s, `setup.exe` en accountservice-image). Daarvoor **0.20.0** (PR #189, voortgang van ophalen op de pagina van een titel in de bibliotheek; gemerged 29 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd: APK met de uploadsleutel en versionCode 20000 (controle in `android.yml` geslaagd), `.aab`, beide `.deb`'s, `setup.exe` en accountservice-image). Daarvoor **0.19.101** (PR #188, herstel: app bouwt weer; gemerged 28 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd: APK met de uploadsleutel ondertekend, `.aab`, beide `.deb`'s, `setup.exe` en accountservice-image). Daarvoor **0.19.100** (PR #187, beveiliging: alle punten uit de audit van 28 okt; gemerged 28 okt met toestemming van de eigenaar, alle checks groen; release onvolledig: geen APK en `.aab`, zie 0.19.101). Daarvoor **0.19.99** (PR #186, meldingen in de app in Vidalune-stijl; gemerged 28 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd, Kotlin-build geslaagd). Daarvoor **0.19.98** (PR #185, voortgang van aanvragen, crash bij Bibliotheken in de app; gemerged 28 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd, Kotlin-build geslaagd). Daarvoor **0.19.97** (PR #184, Beheer in de app, cast als kaartjes op de telefoon; gemerged 26 okt door de eigenaar; release gecontroleerd). Daarvoor **0.19.96** (PR #183, tv-ondertitelmenu en tab Stijl, sneller spoelen, HLS in de app; gemerged 25 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd, Kotlin-build geslaagd). Daarvoor **0.19.95** (PR #182, ondertitel laden bij casten en in de app, CC zichtbaar, stemmen versterken per account, metadata altijd vers; gemerged 25 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd). Daarvoor **0.19.94** (PR #181, castbalk onderaan in app en website, vloeiend wegvegen, rustiger schuiven op de tv; gemerged 23 okt met toestemming van de eigenaar, alle checks groen; release gecontroleerd, Kotlin-build geslaagd). Daarvoor **0.19.93** (PR #180, één stijl op tv/telefoon/website, tv-fixes, grote cast-bediening op de computer; gemerged 23 okt met toestemming van de eigenaar, alle checks groen). Daarvoor **0.19.92** (PR #179, tv-stijl grijspaars met gloed, lage bovenbalk, strakkere detailpagina, vloeiend schuiven; gemerged 23 okt; release compleet volgens de eigenaar, app in de gesloten test van Play). Daarvoor **0.19.91** (PR #178, casten bereidt grote bestanden eerst voor, geen 2100; cast-bediening wegvegen; gemerged 22 okt, release gecontroleerd). Daarvoor **0.19.90** (PR #177, ongebruikte code, teksten en bestanden opgeruimd; gemerged 22 okt op verzoek van de eigenaar, alle checks groen). Daarvoor **0.19.89** (PR #176, tv: focusrand om de poster en wit op knoppen, donkere detailpagina, Terug-knop in de speler en ↑ verbergt de bediening; gemerged 22 okt op verzoek van de eigenaar, alle checks groen). Daarvoor **0.19.88** (PR #175, tv: details onderaan, focusrand binnen het item, rasters van de schermrand, aanvraagscherm in tv-opbouw; gemerged 22 okt op verzoek van de eigenaar, alle checks groen). Daarvoor **0.19.87** (PR #174, tv-detailpagina zoals de website en één stap omlaag op het startscherm; gemerged 22 okt op verzoek van de eigenaar; release niet door Claude gecontroleerd, eigenaar: "Je hoeft het niet meer te volgen"). Daarvoor **0.19.86** (PR #173, tv-startscherm zoals de website, ondertitels op tijd, focus na de speler, overslaan, app alleen bouwen als de app verandert; gemerged 22 okt op verzoek van de eigenaar; release gecontroleerd: APK, beide `.deb`'s, `.aab`, `setup.exe` en accountservice-image; Kotlin-build geslaagd). Daarvoor **0.19.85** (PR #172, Cast Connect, casten, tv-app zoals de website; gemerged 22 okt op verzoek van de eigenaar; release gecontroleerd: APK, beide `.deb`'s, `.aab`, `setup.exe` en accountservice-image). Daarvoor **0.19.84** (PR #171, Vidalune-app op Google TV met inloggen via code/QR; gemerged 21 okt; release gecontroleerd: APK, beide `.deb`'s, `.aab`, `setup.exe` en accountservice-image; Android-run inclusief Play-stap geslaagd). Daarvoor **0.19.82** (PR #167, vaste Google Cast-versie; gemerged 20 okt; release gecontroleerd: APK, beide `.deb`'s, `.aab`, `setup.exe` en accountservice-image). Daarna **0.19.83** (PR #168, castfixes; gemerged 21 okt; release gecontroleerd: APK, beide `.deb`'s, `.aab`, `setup.exe` en accountservice-image). Daarvoor **0.19.81** (PR #166, rustig omzetten, ondertitel laden, audiospoor onthouden, seizoenenknop; Android-build faalde, zie 0.19.82). Daarvoor **0.19.80** (PR #165, kopie van de optimizer naast de film en media standaard beschrijfbaar; gemerged 18 okt); release `v0.19.80` gecontroleerd: APK, beide `.deb`'s, `.aab` en `vidalune-0.19.80-setup.exe` aanwezig, accountservice-image na de Windows-workflow geslaagd. Daarvoor 0.19.79 (PR #164, tv-speler volledig te bedienen met de afstandsbediening), 0.19.78 (PR #163, eigen tv-speler en geen zwart vlak achter de ondertitels), 0.19.77 (PR #162, ondertitels gelijk na verder kijken tijdens een transcode), 0.19.76 (PR #161, seizoenen aanvragen op de seriepagina zelf), 0.19.75 (PR #160, andere seizoenen van een serie aanvragen), 0.19.74 (PR #159, Vidalune voor Windows), 0.19.73 (PR #158, 1080p-afleveringen niet meer als 720p), 0.19.72 (PR #157, wachtwoord in de app), 0.19.71 (PR #156, in- en uitloggen in de app, onleesbaar bestand), 0.19.70 (PR #155, app automatisch naar de interne test van de Play Store), 0.19.69 (PR #154, Control Center overzichtelijker), 0.19.68 (PR #153, Seerr per gebruiker, privacybeleid, geen TMDB-sleutel/ondertitelinstellingen in Beheer), 0.19.67 (PR #152, app-bundel voor de Play Store), 0.19.66 (PR #151, donker scherm op de tv, hervatpunt blijft bij casten, cast-pagina alleen voor Chromecasts), 0.19.65 (PR #150, casten: verbinden zichtbaar, hervatten, meteen de besturing), 0.19.64 (PR #149, castknop rechtsboven), 0.19.63 (PR #148, eigen cast-speler), 0.19.62 (PR #147, verwijzing per catalogusrij), 0.19.61 (PR #146, technische info ingeklapt), 0.19.60 (PR #145, metadata via vidalune.com meteen), 0.19.59 (PR #144, metadata via vidalune.com voor iedereen), 0.19.58 (PR #143, één lijst op Aanvragen en Optimalisatie), 0.19.57 (PR #142, mail-instellingen), 0.19.56 (PR #141, mailsysteem), 0.19.55 (PR #140, app alleen via het Vidalune-account), 0.19.54 (PR #139, zwarte balken bij spoelen), 0.19.53 (PR #138, beheerinstellingen op de juiste pagina), 0.19.52 (PR #137, zijbalk tegen de rand), 0.19.51 (PR #136, zijbalk in Beheer), 0.19.50 (PR #135, spoelen binnen één stream), 0.19.49 (PR #134, ondertitels vooraf klaarzetten en onderhoudsvenster), 0.19.48 (PR #133, aanvraagknop), 0.19.47 (PR #132, cast-ondertitelstijl, bugaudit en vervangen schijf),  0.19.46 (ondertitels na vooruitspoelen), 0.19.45 (PR #129, hervatbare en stopbare optimalisaties). Daarvoor 0.19.44 (PR #128, repo-brede bugfixronde en optimalisatiebediening onder Beheer), 0.19.43 (PR #126, inclusief #125: DNS-opschoning en optimalisatiewachtrij), 0.19.41 (PR #124, DNS-01; afspelen werkt in productie), 0.19.37 (PR #120, autoritatieve TXT-controle), 0.19.36 (PR #119, DNS-01-wachtstap), 0.19.35 (PR #118, directe media-endpoints), 0.19.34 (PR #117, CSP), 0.19.33 (PR #115, publieke serverpoort), 0.19.25 (PR #102, startscherm), 0.19.24 (PR #101, persistent geoptimaliseerde
  afspeelkopieën), 0.19.23 (PR #100, Sonarr/Radarr-integratie),
  0.19.22 (PR #99, JSON-LD voor de publieke site),
  0.19.21 (PR #98, cast-remote-fixes en SEO-basis),
  0.19.19 (PR #96, Seerr-filters op Films en Series), 0.19.18 (PR #95, Genres-dropdown en catalogusfilters),
  0.19.17 (PR #94, Home-hero en Seerr in Films/Series), 0.19.16 (PR #93, desktop/tablet topnav en
  gecombineerde genrepagina), 0.19.15 (PR #92, genrepagina's voor bibliotheek en Seerr), 0.19.14 (PR #91,
  lokale Seerr-resultaten openen metadata), 0.19.13 (PR #90,
  laadstatusfix), 0.19.12 (PR #89,
  Cast HLS-duur, ondertitelstijl, veilige bibliotheekpaden en APT), 0.19.11 (PR #87, castvoortgang),
  0.19.10 (PR #86), 0.19.9 (PR #85), 0.19.8 (PR #84) en 0.19.7 (PR #83).
- Nog te doen door de eigenaar: castknop (0.19.6) testen op een telefoon; nagaan of het scrollprobleem
  weg is; de app na inloggen proberen.
- De eigenaar test verder en meldt alles wat hij tegenkomt; dat komt hieronder.
- De volgende update wordt **één grote update** met alles wat hieronder staat en is goedgekeurd.
- Hardware van de eigenaar: AMD Athlon II X2 260 (2 cores), media op een NAS, Docker (Debian 12,
  ffmpeg 5.1). Altijd testen met een film van volledige lengte op trage hardware, niet met korte clips.

## Werkafspraken

- Alleen bouwen als de eigenaar het zegt. Eén PR per versie.
- **Geen leervragen meer** (eigenaar 27 nov: "haal eruit dat je leervragen moet stellen"): gewoon bouwen en kort
  uitleggen wat er veranderd is.
- De eigenaar merget zelf als alles groen is; geen updates sturen tenzij gevraagd.
- **Geen geplande controles** (eigenaar 12 nov: "doordat jij een scheduled check in had staan was mijn usage op"): geen
  `send_later`/geplande taken en geen PR-abonnement om checks of een release af te wachten; elke keer wakker worden
  kost tegoed. Na een push of merge één keer zeggen wat er loopt en stoppen; pas kijken als de eigenaar erom vraagt.
- **Nooit emoji** (eigenaar 14 dec): ook geen tekensymbolen als icoon (✓, ★, ▶, ‹ ›); altijd de iconen (lucide op de
  website, Feather in de app, SVG op de tv-speler en het Control Center). Ook niet in voorbeeldplaatjes.
- **Nooit links naar de chat/sessie** in pull requests, PR-teksten of commitberichten.
- Na een merge: controleren dat release `v<versie>` de APK en beide `.deb`-bestanden (amd64 en arm64) heeft. Sinds 0.20.41
  doet de job `check` in `release.yml` dat zelf (APK, `.aab`, beide `.deb`'s, `setup.exe`); rood = onvolledig.
- Bij een nieuwe versie: `app/app.json` (version + versionCode), alle `package.json`'s, de versies in
  de lockfiles bijwerken. De versietests lezen `APP_VERSION`; geen vaste versietekst meer aanpassen.
- **App alleen bouwen als de app verandert** (eigenaar 22 okt: "je moet niet bij elke verandering de app build te laten
  draaien"; "de app build moet pas gebeuren als de PR gepushed wordt naar de main"; "als de app echt verandert de app
  build doen, maar zolang de app niet verandert hoef je het niet te builden"): geen APK-build meer met de hand op de
  branch. Bij de release bouwt `android.yml` alleen als er in `app/` meer dan het versienummer veranderd is
  (`app-changed.sh`); anders gaan de APK en het `.aab` van de vorige release mee (met hun eigen versienummer) en gaat
  er niets naar Play. Releasecontrole: dan staat er een APK van een oudere versie bij de release, dat is goed. Kotlin
  wordt pas bij de release gecompileerd; faalt die build, dan een herstelversie. Ingevoerd in 0.19.86.
- **Zuinig met GitHub-buildminuten** (de eigenaar zat op 90%, 2 okt): pas pushen als een versie klaar
  en lokaal getest is; planning-updates meesturen met code in plaats van apart. Sinds 0.19.9 draaien
  APK, `.deb`'s en de arm64-test alleen bij een release (na de merge), niet bij PR-pushes; CI draait
  niet bij alleen `*.md`-wijzigingen; de cloud-image één keer per release (na de APK).
- Zod-validatie en autorisatie op elk endpoint, Drizzle-migraties, tests voor alles (nooit tests weghalen).
- README beschrijft alleen wat bestaat. Geen andere mediaservers of streamingdiensten noemen in
  projectteksten (Seerr mag). Geen AI-functies. Externe diensten zijn opt-in (uitzondering, besluit eigenaar 30 okt:
  gekoppelde servers delen intro- en aftitelingtijden standaard met vidalune.com; de beheerder kan het uitzetten).
  **Uitzondering (eigenaar 12 dec):** Plex en Jellyfin mogen bij naam genoemd worden, maar alleen bij het overnemen van
  de kijkgeschiedenis (0.20.32: scherm, uitleg, README).
- **Alles gelijk op website, tv en app** (eigenaar 20 nov: "ik wil dat alle functies die op de website beschikbaar zijn
  ook volledig beschikbaar zijn op de tv en in de app, zo hou je alles gelijk"; "ik wil vidalune scherp en netjes
  houden"). Bij elke nieuwe functie op de website ook de telefoon en de tv; verbeterpunten die ik tegenkom melden.
- **Geen namen van grote muziekdiensten** (eigenaar 18 dec): nergens noemen, ook niet als voorbeeld (code, tests, README,
  planning, commits, PR-teksten).
- OpenSubtitles-gegevens alleen via het Control Center, nooit in compose. De apt-ondertekeningssleutel
  nooit in de chat.

## Versie 0.19.88 (tv: details onderaan, focus en schermrand in de hele app)

- **Tv-detailpagina mist de metadata** (eigenaar 22 okt, foto van MobLand op 0.19.87: "Dit is al goed begin, er is geen
  detailed pagina met de meta data"). Nu staan op de tv alleen titel, jaar/zender/seizoenen, 2-4 regels beschrijving,
  knoppen, seizoenen en afleveringen. De server geeft al meer mee dan de app gebruikt: bij een serie ook `cast` en
  `crew` (makers), bij een film regisseur, cast, tagline en genres (`backend/src/routes/library.ts`; de website toont ze
  met `CastRow` en "Gemaakt door"). Voorstel: onderaan de tv-pagina (één stap omlaag na de afleveringen) een blok
  "Details" zoals op de website: volledige beschrijving, genres, waardering, makers/regisseur en een rij cast met foto
  en rol. Navragen of hij dat bedoelt, of een aparte infopagina/knop.
  Eigenaar (22 okt, met foto van het aanvraagvenster op de tv): "Ja doe maar onderaan, en sommige dingen komen niet goed
  in beeld check het over de hele app". Gebouwd:
  - `TvAbout` (`TvDetail.tsx`, logica `aboutFacts`/`initials` in `lib/tvDetail.ts`) onderaan film- en seriepagina: hele
    beschrijving (en tagline), genres, regie of "gemaakt door", zender, oorspronkelijke titel als die anders is, en de
    cast met foto en rol. Beide te kiezen met de pijltjes, zodat de pagina erheen schuift.
  - Focusrand: buiten het item afgeknipt door lijsten en vensters (op de foto twee losse lijnen boven en onder
    "Season 4"). Op de tv nu binnen het item (`outlineOffset: -3`, `styles.focused` in `ui.tsx`); geldt voor de hele app.
  - Aanvraagvenster: rijen met binnenmarge, venster hooguit 760 breed.
  - Rasters (Films, Series, Genres, lijsten): op de tv 48 van de rand en 20 tussen de posters (`gridLayout(width, tv)`),
    genres in vier kolommen; geen dubbele kop onder de bovenbalk bij Films, Series, Genres en Account; Zoeken van de rand.
  - Aanvraagscherm van een catalogustitel op de tv in dezelfde opbouw (`TvDetail`, `TvAbout`, rij vergelijkbare titels).
  Niet op een echte tv te zien; telefoon ongewijzigd. Tests: `tvDetail.test.ts`, `layout.test.ts`; app 226 tests,
  typechecks en lint (4 bekende waarschuwingen) slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1988) en beide lockfiles bijgewerkt.
- PR #175 gemerged 22 okt op verzoek van de eigenaar ("merge het maar"; alle checks groen). De PR-tekst kreeg
  automatisch een voettekst met een sessielink; die is vóór de merge weggehaald, net als achteraf bij #174.

## Versie 0.19.89 (tv: focusrand, donkere detailpagina, Terug-knop in de speler)

- **Paarse focusrand staat niet mooi** (eigenaar 22 okt, foto van Movies op de tv met 0.19.88). In rasters en rijen
  (Films, Series, Genres, lijsten, zoeken, Verder kijken, catalogus) liep de rand om de hele kaart: hoekig om poster
  plus titel en jaar, de afgeronde hoeken van de poster niet gevolgd en over de tekst heen. Nu om alleen de poster
  of still, met dezelfde afgeronde hoeken (`FocusRing`; `FocusPressable` met children als functie tekent geen eigen
  rand), zoals op het startscherm. `PosterCard`/Verder kijken in `media.tsx`, `DiscoverCard`. Telefoon ongewijzigd
  (daar krijgt niets de focus). App 226 tests en typecheck slagen; op de tv te bevestigen.
- **Rest van de app nagelopen** (eigenaar 22 okt: "Check het of het bij andere pagina's het ook gebeurt"). Hetzelfde bij
  de afleveringen in Zoeken (rand nu alleen om de still). Waar de rand (binnen het item) over tekst of iconen viel, op de
  tv binnenmarge en afgeronde hoeken: "Alles bekijken" bij rijen, "Alles kiezen" in het aanvraagvenster, wissen in
  Zoeken (`styles.tvLink`), de rijen op Account, en "Alle genres" en de genrerijen. Knoppen, seizoenen, cast,
  afleveringen op de detailpagina en het startscherm waren al goed. Lint 0 fouten (4 bekende waarschuwingen).
- **Achtergrond van de detailpagina te helder** (eigenaar 22 okt: "kan er iets van een schaduw over de achtergrond heen
  zodat de tekst meer zichtbaarder wordt"). `TvDetail`: foto minder fel (0,45), een donkere laag over het hele beeld,
  het verloop onderaan hoger (80 %) en een lichte schaduw achter titel, feiten en beschrijving. Geldt voor film, serie
  en aanvraagpagina op de tv; telefoon ongewijzigd.
- **Terug-knop in de tv-speler** (eigenaar 22 okt: "zodat mensen altijd het gevoel hebben dat ze terug kunnen").
  Linksboven naast de titel een knop met pijl, zichtbaar zodra de bediening er staat; OK verlaat de speler (`top` in
  `TvState`, actie `exit` in `lib/tvRemote.ts`, `TvPlayer.tsx`). De Terug-toets van de afstandsbediening werkt zoals
  voorheen. Telefoon had al een terugknop.
  Daarna (eigenaar 22 okt): "Als de player zichtbaar is moet je met pijltje naar boven de player weg kunnen doen". Nu
  verbergen ↑ en ↓ de bediening; de Terug-knop is bereikbaar met ← vanaf de eerste knop van de rij (→ of ↓ terug naar
  de rij, ↑ verbergt). Tests in `tvRemote.test.ts`; app 228 tests.
- **Paarse knoppen geselecteerd niet te zien** (eigenaar 22 okt: "de omlijning is ook paars"). De focusrand van
  `FocusPressable` (`styles.focused` in `ui.tsx`) is op de tv nu wit in plaats van de accentkleur; geldt voor alle
  knoppen, tabbladen en rijen in de app. Posters, stills en cast houden hun paarse rand (daar is de achtergrond een
  foto). Telefoon ongewijzigd.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1989) en beide lockfiles bijgewerkt. PR aangemaakt op
  verzoek van de eigenaar ("Maak de PR aan", 22 okt).
- PR #176 gemerged 22 okt op verzoek van de eigenaar ("Merge het maar als het groen is"; alle checks groen). Release
  `v0.19.89` compleet: APK, beide `.deb`'s, `.aab` en `vidalune-0.19.89-setup.exe`. De Debian-test op Ubuntu 24.04 faalde
  eerst op een kapotte download van Ubuntu's server ("Hash Sum mismatch" bij `apt update`, niet onze code); na één
  herstart groen, daarna liep de keten door. De eigenaar zette de app daarna in de gesloten test van de Play Store.

## Versie 0.19.90 (app opgeruimd)

- Op verzoek van de eigenaar (22 okt: "Check de hele app op foutcodes of achtergebleven code en files wat niet meer nodig
  is"; daarna "Alle code wat geen functie meer heeft mag weg"). Nagelopen met `knip` en `tsc --noUnusedLocals`: geen
  fouten, alle schermen, onderdelen, plaatjes en beide native modules worden gebruikt. Weggehaald:
  - het oude inloggen op de server zelf en koppelen met een code (`signInWithPassword`, `startPairing`, `checkPairing` in
    `src/lib/auth.ts`, sinds 0.19.55 niet meer gebruikt; in 0.19.55 toen bewust laten staan), met hun tests;
  - `connectPending`/`PENDING_CONNECT_KEY`/`KeyStore` in `src/lib/cloud.ts` (niets schreef die sleutel nog), met hun tests;
  - vier ongebruikte teksten (`account.signedInAs`, `signOutOthers`, `passwordChangedOthers`, `appWeb`), Engels en
    Nederlands;
  - een ongebruikte import in `Discover.tsx`, en het `web`-blok met `favicon.png` uit `app.json` (de app is alleen Android).
  De tests die weg zijn, testten alleen de weggehaalde code (eigenaar akkoord). De server-API voor koppelen met code
  (`/api/auth/pair/*`, websitepagina `/link`) blijft: die hoort bij de server, niet bij de app.
- Daarna (eigenaar: "Ja check de rest ook maar en maak daarna de PR") server, website en accountservice nagelopen met
  `knip` (ook alleen-productie, om code te vinden die alleen tests nog gebruiken) en `tsc --noUnusedLocals`. Weggehaald:
  - server: `segmentAt` (`backend/src/playback/hls.ts`, alleen nog in een test) en `badRequest` (`http-error.ts`, nergens);
    een ongebruikte parameter in `segments/visual.ts` heet nu `_`;
  - website: 17 ongebruikte teksten in Engels en Nederlands (o.a. `nav.settings`, `server.url`/`urlHint` van het oude
    adresveld, `optimization.queue.intro` met de verouderde tip "maak een kopie vanaf de filmpagina", `player.backTitle`/
    `forwardTitle`, `settings.tabs.serverMetadata`/`libraries`), met de verwijzingen ernaar in `i18n.test.tsx`.
  Bewust gelaten: `docker/velyx` (oude naam van de beheer-CLI, voor bestaande installaties), `scripts/brand-icons.mjs`
  (maakt de iconen opnieuw), `resetSplash` (hulp voor tests), de `.d.ts`-bestanden van de tv-speler (typen voor de tests)
  en de `file`-parameter van `serve` in `direct-play.ts` (zelfde aanroep als de andere afspeelwijzen). Geen ongebruikte
  pakketten of bestanden gevonden.
- Backend 607, app 224, frontend 357 en cloud 207 tests slagen; alle typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen.
  De app verandert, dus de release bouwt de APK en het `.aab`.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1990) en beide lockfiles bijgewerkt.
- PR #177 aangemaakt 22 okt op verzoek van de eigenaar ("maak daarna de PR"); automatische voettekst met sessielink
  meteen weggehaald.
- PR #177 gemerged 22 okt op verzoek van de eigenaar ("Merge het maar"; alle checks groen).

## Versie 0.19.91 (casten: eerst voorbereiden, geen 2100; bediening wegvegen)

- Op verzoek van de eigenaar (22 okt: "Bouw het maar, en kan je een dropdown icon linksboven maken dat een smooth dropdown
  doet als je aan het casten bent zodat je makkelijker uit de bediening kan als je aan het casten bent").
- **Foutcode 2100** (oorzaak zie "Gemeld tijdens het testen"): `/api/cast/session` geeft `preparing: true` als de tv HLS
  van gekopieerde video krijgt en de keyframes nog niet bekend zijn, en start het lezen meteen (normale prioriteit,
  `HlsSessions.prepare`). Nieuw `GET /api/cast/ready?fileId=&optimizationId=` (ingelogd, Zod strikt, bibliotheektoegang):
  `ready`, `reading` of `failed` (`HlsSessions.preparing`). Website (`useCast`) en app (`castLoad`) vragen elke 2 s na en
  geven de tv de titel pas als het klaar is, met "Voorbereiden voor de tv… Een groot bestand wordt eerst één keer gelezen";
  onleesbaar bestand: duidelijke melding. Wat de tv zelf start (volgende aflevering, ander audiospoor via
  `/api/cast/tv/session`) wacht op de server zelf (409 bij een onleesbaar bestand). Bij een aflevering leest de server
  meteen op de achtergrond de keyframes van de volgende (`warmNextEpisode`, ook als de tv `/api/cast/tv` vraagt).
  Mislukt het laden op de tv toch, dan zegt de app "De tv kon deze titel niet laden" in plaats van de code
  (`castLoadFailed`).
- **Bediening wegvegen (app)**: linksboven op de cast-afstandsbediening een pijltje omlaag; de bediening schuift soepel
  naar beneden weg (280 ms) en het scherm sluit; de tv speelt door en bewaart zelf de voortgang. Website ongewijzigd.
- Tests: backend (voorbereiden → klaar → afspeellijst, onleesbaar bestand, toegang, volgende aflevering vooraf; de eerste
  drie falen op de oude code; de testafleveringen zijn nu echte korte video's), website (de tv krijgt de titel pas na
  "ready"; onleesbaar), app (`waitForCastReady`, `castLoadFailed`). Backend 611, frontend 359, cloud 207, app 227 tests;
  alle typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen.
- Door de eigenaar te testen: vanuit de app casten, tijdens het afspelen een andere serie kiezen (melding "Voorbereiden",
  daarna speelt hij, geen 2100); het pijltje linksboven; daarna de volgende aflevering (moet meteen starten).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1991) en beide lockfiles bijgewerkt.
- PR #178 aangemaakt 22 okt op verzoek van de eigenaar ("maak de pr maar"); automatische voettekst met sessielink meteen
  weggehaald. Gemerged 22 okt met toestemming van de eigenaar ("Als alles groen is mag je het mergen"; alle checks groen).
  Release `v0.19.91` gecontroleerd: APK, beide `.deb`'s, `.aab`, `vidalune-0.19.91-setup.exe` en de accountservice-image.

## Versie 0.19.92 (tv-stijl: grijspaars, gloed, lage bovenbalk, strakkere detailpagina, vloeiend schuiven)

- Wens eigenaar (22 okt, voorbeeldontwerp "Cosmic Drift": "Hoe mogelijk is het om dit type UI er in te maken zodat het wat
  netter en strakker wordt"). Voorstel aan de eigenaar, alleen tv, telefoon ongewijzigd (`TvDetail.tsx`):
  - achtergrondfoto alleen rechts en helder, naar links overlopend in donker (horizontaal verloop in plaats van de
    dimlaag over het hele beeld);
  - grote titel met het jaar in lichtere letters, één feitenregel met scheidingstekens;
  - Afspelen gevuld in de accentkleur, Kijklijst en Favoriet als omlijnde knoppen met icoon;
  - cast als staande kaartjes met foto en naam eronder; vergelijkbare titels met voortgangsbalk in een eigen rij (niet
    gemengd met de cast in één rij: verwarrend met de pijltjes).
  - Niet beschikbaar zonder serverwerk: leeftijdskeuring (PG-13; Vidalune haalt die niet op bij TMDB) en het logo van de
    zender (alleen de naam is bekend). Voorstel: eerst weglaten / alleen de naam.
- Besluit eigenaar (22 okt): "de cast moet altijd onderaan staan als het een serie is onder de afleveringen". Dus bij een
  serie: knoppen, seizoenen, afleveringen, en daaronder de cast. Bij een film nog navragen (cast direct onder de knoppen
  zoals in het ontwerp, of ook onderaan).
- Leeropdracht gegeven: hoe het horizontale verloop te maken (hint: `assets/fade.png` in de tv-speler).
- Wens eigenaar (22 okt): "Kunnen we de style over de hele Chromecast app meenemen, met paarse gloed onder de knoppen
  of hero's". Kan met React Native 0.86 zonder extra pakketten: `boxShadow` (gekleurde, zachte gloed) en een verloop als
  achtergrond. Voorstel: één gedeelde stijl in `ui.tsx`/`theme.ts` (gloed onder de gevulde hoofdknop en onder het
  gekozen item, zacht paars licht onder hero's, omlijnde knoppen) en die overal op de tv gebruiken: Home, Films, Series,
  Genres, Zoeken, Account, detail- en aanvraagpagina. Let op de Chromecast: gloed alleen op het item met de focus en op
  de hoofdknop, niet op elke poster (zwakke grafische chip). Telefoon ongewijzigd. Samen met de detailpagina als 0.19.92.
- Besluiten eigenaar (22 okt): bij een film staat de cast ook onderaan, onder het blok "Details" (About); bij een serie
  dus: afleveringen, Details, cast. De gloed alleen op de film/serie (poster of kaart) waar je op staat ("is ook mooier"),
  niet op alles. Eigenaar (22 okt): "als je op een hero zit dat iets de lucht in komt doe dat met een paarse gloed eronder
  en dat alleen voor de hero waar je op staat": het item met de focus wordt nu al groter (10 %, `TvHome`, posters en
  kaarten); daar komt een zachte paarse gloed onder, alleen bij dat item. Gebouwd in 0.19.92.
- Eigenaar (22 okt, foto van Home op de tv met Breaking Bad): "Maak de achtergrond kleur paars ook wat donkerder, en de top
  nav mag kleiner of doorzichtiger want het neemt aardig wat ruimte in beslag". Voorstel: bovenbalk lager (minder
  binnenruimte, kleinere tabbladen) en doorzichtig over de hero heen, met een donker verloop van boven zodat de tekst
  leesbaar blijft (zoals de website). Paars: de lichte lavendel (`colors.accent` #b69cff) als vulling van Afspelen en de
  gekozen tab wordt een dieper paars op de tv (tekst wit); de achtergrond van de app (`colors.bg` #14121c) is al bijna
  zwart, op de foto lichter door de camera. Navragen welke van de twee hij bedoelt.
  Eigenaar (22 okt): "Kan de paarse knoppen, paars grijs achtig worden met een klein beetje gloed net als op de
  voorbeeld". Dus de gevulde knoppen op de tv (Afspelen, gekozen tab) gedempt grijspaars zoals in het Cosmic Drift-ontwerp
  (eerst #7f6bb3; eigenaar na het voorbeeld 22 okt: "Knop mag wat grijzer", dus rond #6b6582, witte tekst) met een
  kleine vaste paarse gloed; de andere knoppen omlijnd in hetzelfde paars. De
  achtergrond van de app blijft zoals hij is.
  Daarna (eigenaar 22 okt): "Denk grijs met paars wel mooi is, dus achtergrond wat grijzig met paars er door heen". Dus
  op de tv ook de achtergrond: van bijna zwart (#14121c) naar donker grijs met een vleugje paars, zoals het voorbeeld
  (rond #1d1c25; vlakken en kaarten iets lichter, rond #26242f). Gebouwd in 0.19.92.
- Wens eigenaar (22 okt): "Kunnen we de besturing wat smoother aan laten voelen dus als iemand naar beneden gaat dat het
  soort van swipen voelt maar dan wat sneller". Nu: `TvHome` schuift met `ScrollView.scrollTo({ animated: true })`; op
  Android heeft die een vaste duur en verloop die niet in te stellen zijn, en rijen naar links/rechts schuift Android zelf
  bij elke focusstap (schokkerig). Voorstel: zelf schuiven met `Animated` op de native thread (kort, rond 200 ms, snel
  begin en zacht uitlopen, als een veeg), onderbreekbaar zodat snel achter elkaar drukken of vasthouden meteen doorgaat
  vanaf waar het is in plaats van te wachten. Voor omlaag/omhoog op Home én opzij in de rijen; daarna dezelfde manier op
  de detailpagina en de rasters (Films, Series, Genres). Op de tv te testen (Chromecast is traag; native driver nodig).
  Meenemen in 0.19.92.
- Voorbeeldplaatjes (Home, detailpagina, onderaan met Details en cast) naar de eigenaar; "Knop mag wat grijzer" (daarna
  #6b6582); daarna "Doe dit maar bouwen, misschien pakt het iets anders uit op de Chromecast zelf daar wil ik het eerst
  goed bekijken" (22 okt). Gebouwd, alleen voor de tv (telefoon ongewijzigd):
  - Kleuren in `lib/palette.ts` (`palette(tv)`, getest; `theme.ts` kiest met `Platform.isTV`): achtergrond #1d1c25,
    vlakken #26242f, gevulde knoppen `colors.button` #6b6582 met witte tekst (op de telefoon gelijk aan de accentkleur).
    Gevulde knoppen met een kleine gloed (`GLOW.button`), andere omlijnd (`tvButton` in `ui.tsx`, `Button`, `Toggle`,
    knoppen in de hero, seizoenen, gekozen tab en keuzes in Genres/Account/tv-speler).
  - Gloed: `Lift` (`ui.tsx`): de poster, kaart, aflevering of castkaart waar je op staat komt iets omhoog (6 punten) met
    een paarse gloed eronder (`GLOW.focus`, `boxShadow`); alleen dat item. Rijen kregen ruimte onder voor de gloed.
  - Bovenbalk (`TvTopBar`): 60 hoog (was ~67 met rand), kleiner logo en tabbladen, ligt over het scherm; op Home
    doorzichtig met een donker verloop over de hero, elders op de achtergrondkleur (schermen beginnen eronder,
    `TV_TOP_BAR`). De hero van Home loopt tot boven door.
  - Verlopen (`Shade`) lopen nu in de achtergrondkleur over (`assets/shade.png`/`shade-side.png`, wit, getint);
    `fade-side.png` weggehaald (niet meer gebruikt).
  - Detailpagina (`TvDetail`): foto rechts (vanaf 30 %) helder, naar links in de achtergrond; titel 52 met het jaar in
    lichte letters, één feitenregel met • (`factLine`, getest), knoppen op één rij, daaronder het verhaal. Cast als
    staande kaartjes met foto, naam en rol onderaan onder Details (film en serie); op de aanvraagpagina staan de
    vergelijkbare titels nu boven Details, zodat de cast onderaan blijft.
  - Schuiven op Home: `glideTo` (`modules/vidalune-tv`, Kotlin `VidaluneTvModule.glideTo`): Android's eigen
    `smoothScrollTo` (snel begin, zacht uitlopen) in plaats van React Natives `scrollTo` (dat ook traag begint); snel
    achter elkaar drukken springt meteen door. Terugval op `scrollTo` als de module er niet is.
  - Niet gedaan: leeftijdskeuring en zenderlogo (serverwerk); de rijen opzij schuift Android zelf (al vloeiend).
  - Tests: `palette.test.ts`, `factLine` in `tvDetail.test.ts`; app 231 tests, typechecks, lint (4 bekende
    waarschuwingen) en de Android-bundel (Hermes-export) slagen. Kotlin wordt pas bij de release gecompileerd. Op de
    Chromecast te bekijken: kleuren (camera's maken het lichter), gloed, bovenbalk, detailpagina, schuiven.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1992) en beide lockfiles bijgewerkt.
- PR #179 aangemaakt 23 okt op verzoek van de eigenaar ("Maak de PR"); automatische voettekst met sessielink meteen
  weggehaald. Gemerged 23 okt op verzoek van de eigenaar ("merge het maar"; alle checks groen). Eigenaar (23 okt):
  "Alles is goed gemaakt, ik heb de app gepushed naar de gesloten test"; de gesloten test wacht op Google's beoordeling.

## Versie 0.19.93 (één stijl op tv, telefoon en website; fixes uit de tv-foto's)

- Eigenaar (23 okt, drie foto's van 0.19.92 op de tv: "Dit is hoe het eruit ziet"). Gevonden en gemeld: (1) de titel van de
  aflevering (en "Up next"/"Next:") stond dubbel onder Verder kijken en in de hero; (2) bij omlaag naar Verder kijken
  stonden Play en Details van de hero half onder de doorzichtige bovenbalk; (3) de knoppen op de detailpagina liepen
  over drie regels. Eigenaar: "voor de rest heb je volledig gelijk doe dat maar, kan dezelfde style in de app en op de
  website doen dan hou je alles in 1 style". Daarna: "je ziet onderaan de hero kleine hoekjes zitten" (de kaart met de
  focus).
- Dubbele titel: de server zet titel en een Engelse "Next:" al in `subtitle`; tv en telefoon plakten ze er nog eens
  achter. Nu `continueLine` (`app/src/lib/continue.ts`, getest) uit de losse velden. De website deed het al goed.
- Bovenbalk: zodra een rij onder de hero de focus heeft, gaat de hero helemaal uit beeld (`rowScroll(..., atLeast)`) en
  krijgt de balk de achtergrondkleur (`overHero` in `lib/tvHome.ts`, getest; `TvTopBar` volgt het).
- Hoekjes: het donkere verloop onderin een kaart werd op Android niet mee afgerond; `Shade` en de artwork krijgen de
  binnenhoek van de kaart (`radius`, `CARD_INNER`), ook bij de afleveringen.
- Detailpagina: de tekst blijft links (60 %), de knoppen mogen breder; Watchlist, Favoriet en Gezien zijn op de tv ronde
  knoppen met alleen een icoon (voorgelezen wat ze doen), zodat alles op één rij past.
- Eén stijl: de telefoon-app gebruikt nu dezelfde kleuren als de tv (`palette`, geen tv-verschil meer) en dezelfde
  knoppen (`buttonLook`: grijspaars gevuld met gloed, omlijnd in paars, afgeronde hoeken). Website (`index.css`):
  achtergrond, vlakken en lijnen grijs met paars, nieuwe kleuren `button`/`outline`, gevulde knoppen grijspaars met
  gloed (`shadow-glow`), secundaire knoppen omlijnd, posters en Verder kijken komen bij muis/focus omhoog met paarse gloed
  (`shadow-lift`). Ook `index.html`, `offline.html` en het manifest. Accountsite en Control Center (`cloud/web/style.css`)
  dezelfde kleuren en knoppen. De cast-webspeler op de tv is niet veranderd.
- Casten vanaf pc/laptop (eigenaar 23 okt, foto: "de besturing wordt donkerder en daardoor lijkt het niet te werken";
  "misschien een manier maken dat als iemand via de pc of laptop casted er een grotere besturing komt"). Oorzaak: op een
  computer lag tijdens casten een donkere laag (`bg-bg/80`, z-10) over de gewone bedieningsbalk; klikken ging er wel
  doorheen. Nu krijgt ook een computer de grote afstandsbediening van de telefoon (`CastRemote`, was `MobileCastRemote`
  met `md:hidden`), met een terugknop; de gewone balk is weg tijdens casten. Ook "0:00 / 0:00": bij direct afspelen kwam
  de lengte van de eigen video, die tijdens casten nooit laadt; nu terugval op de lengte van de server. Test
  (`PlayerCast.test.tsx`) faalt op de oude code. Teksten `castingTo`/`castingHint` weg (niet meer gebruikt).
- Tests: app 235 (`continue.test.ts`, `tvHome.test.ts`, `palette.test.ts`), frontend 360, cloud 207; alle typechecks, lint
  (0 fouten, 4 bekende waarschuwingen) en de frontend-build slagen. Website lokaal gedraaid en bekeken (setup, Home,
  Beheer). Op de tv en telefoon te bekijken.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1993) en beide lockfiles bijgewerkt.
- PR #180 aangemaakt 23 okt op verzoek van de eigenaar ("Maak de PR aan, en als alles groen is mag je het pushe[n]");
  automatische voettekst met sessielink meteen weggehaald. Gemerged 23 okt (alle checks groen). Release `v0.19.93` nog te
  controleren.

## Versie 0.19.94 (castbalk onderaan, vloeiend wegvegen, rustiger schuiven op de tv)

- Op verzoek van de eigenaar (23 okt, na het voorbeeldplaatje: "Misschien met een tekentje voor de logo dat je weer naar
  volledig scherm kan, maak de dropdown en up motion heel smooth"; daarna "Maak het maar"). Melding: na het wegvegen van
  de cast-bediening in de app was de titel nergens meer te zien terwijl de tv doorspeelde.
- **App (telefoon)**: `CastMiniBar` net boven de tabbalk zolang een Chromecast een Vidalune-titel speelt: poster met
  ⤢-teken, titel, naam van de Chromecast, pauze/afspelen en een dunne voortgangslijn. Komt in 340 ms omhoog van achter de
  tabbalk (het scherm erboven maakt mee ruimte) en zakt weer weg als het casten stopt. Tikken opent de afstandsbediening,
  gekoppeld aan wat de tv speelt (`?tv=1`, niets opnieuw laden); vanaf de balk schuift het scherm omhoog
  (`slide_from_bottom`, `bar=1`) en bij sluiten weer omlaag. Wegvegen vanuit de speler zelf: 360 ms, zacht.
  Wat er speelt komt uit de status van de tv (`castNow` in `lib/castNow.ts`, getest): titel, poster, film/aflevering
  (`title` van de zender of `item` van de tv), lengte.
- **Website**: de bestaande mini-speler wordt tijdens het casten een balk over de volle breedte onderaan elke pagina
  (`CastBar` in `Player.tsx`): poster met ⤢ en titel openen de grote bediening weer, 10 s terug, pauze, 10 s vooruit,
  tijdlijn, stoppen (stopt casten en sluit); op een smalle telefoon alleen pauze en een voortgangslijn. De grote
  bediening schuift omhoog (`animate-sheet-up`) en met het pijltje omlaag weer weg (340 ms) naar de balk; de balk komt
  omhoog (`animate-bar-up`) en de pagina krijgt ruimte (`has-cast-bar`). Verlaat iemand de spelerpagina tijdens het
  casten (terug in de browser, een link), dan blijft de speler als balk (`castingRef` in `playback-session.tsx`).
- **Tv**: `glideTo` schuift nu met een eigen animatie van 420 ms (zacht begin, lang uitlopen) in plaats van Android's
  `smoothScrollTo` (altijd 250 ms); snel drukken gaat door vanaf waar hij is. Kotlin wordt pas bij de release
  gecompileerd. Op de Chromecast te voelen; sneller of trager is één getal (`GLIDE_MS`).
- Tests: app `castNow.test.ts`; website (grote bediening schuift weg naar de balk, balk met titel, tijd, openen en
  stoppen; spelerpagina verlaten tijdens casten houdt de balk, faalt op de oude code).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1994) en beide lockfiles bijgewerkt.
- PR #181 aangemaakt 23 okt op verzoek van de eigenaar ("Maak een PR en merge het als alles groen is"); automatische
  voettekst met sessielink meteen weggehaald. Gemerged 23 okt (alle checks groen). Release `v0.19.94` gecontroleerd: APK (Kotlin-build
  geslaagd), `.aab`, beide `.deb`'s, `vidalune-0.19.94-setup.exe` en de accountservice-image.

## Versie 0.19.95 (ondertitel laden bij casten en in de app, CC zichtbaar)

- Eigenaar (23 okt): "Het laten zien dat de ondertiteling geladen wordt moet ook gefixed worden"; "Vooral het casten is
  belangrijk"; daarna: "Het casten heeft ook 2 players nog, de player van google en van vidalune [...] alleen de
  vidalune-player [...] zichtbaar dat de CC aanstaat tijd etc".
- **Tv-speler (cast.vidalune.com)**: "Ondertitel laden…" zolang de gekozen ondertitel nog van de server komt (de server
  leest een ingebouwde ondertitel eerst helemaal, minuten op de NAS); de tv vraagt het bestand zelf op (`SubtitleLoad` in
  `overlay.js`: na 600 ms tonen, een bestand dat er al is flitst niet, elke ondertitel één keer, "kon niet geladen
  worden" 6 s). Naast de tijd een label "CC · <naam>" als er een ondertitel aanstaat (`ccLabel`).
- **App (telefoon en tv-app via Cast Connect)**: hetzelfde "Ondertitel laden…" en "kon niet geladen worden" (een
  foutantwoord van de server gaf eerder stil een lege ondertitel; `cuesFrom` in `lib/vtt.ts`); in de tv-speler van de
  app "CC · <naam>" naast de tijd. De website had het al sinds 0.19.81.
- **Twee spelers**: Google TV tekent zijn eigen bediening over elke cast-webpagina; dat is niet uit te zetten (Google
  heeft alleen `hasMediaControlsOverlay` om het te melden). Alleen Cast Connect geeft enkel de Vidalune-speler: casten naar
  een Chromecast met Google TV opent dan de Vidalune-app. Nodig van de eigenaar: in de Cast Developer Console bij app-ID
  `920BF057` de Android TV-ontvanger `com.vidalune.app` toevoegen, en de Vidalune-app op de tv geïnstalleerd (interne test).
- **Iconen op de tv-detailpagina slecht te zien** (eigenaar 23 okt: "de 3 icons kunnen bij belichte foto's niet goed
  gezien worden"). `TvDetail`: lichte schaduw over de hele foto (zwart 25 %) en een langer verloop naar links en onderaan
  (55 %); de ronde knoppen Watchlist, Favoriet en Gezien op de tv hebben uit een donkere binnenkant (`Toggle`). Telefoon
  ongewijzigd. Op de tv te bekijken.
- Tests: cloud (`SubtitleLoad`, `ccLabel`, onderdelen op de pagina), app (`cuesFrom`). Cloud 209, app 242 tests; alle
  typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen. Op de tv te bekijken.
- **Stemmen versterken** (eigenaar 25 okt, keuze "Stemmen versterken" uit de open wensen). Bleek op de server en de
  website al te bestaan als twee losse schakelaars (Stemmen versterken, Volume gelijktrekken; FFmpeg `pan`/`equalizer`/
  `dynaudnorm` in `audioFilters`, `remux.ts`), maar alleen per browser en niet in de app, de tv-app of bij casten. Nu één
  keuze **Stemmen: Normaal / Stemmen versterken / Nachtstand** (nacht = versterken plus harde scènes zachter), bewaard bij
  het account (`users.pref_audio_mode`, migratie `0029_audio_mode`, `audioMode` in `/api/account/preferences`, Zod). De
  server gebruikt die stand zelf als een speler niets anders vraagt (`accountAudio` in `routes/media.ts`): afspelen in de
  app en tv-app (ook via Cast Connect) en casten (`/api/cast/session`, ook wat de tv zelf start) krijgen zo het
  versterkte geluid. Website: keuze in het audiomenu van de speler en onder Account, gesynchroniseerd met het account
  (`audioModeOf`/`audioModePrefs` in `prefs.ts`). App: bij Audio in het menu van de speler; op de tv onderaan de
  Audio-tab (`audioMenuPick` in `lib/audioMode.ts`, die tab staat er nu altijd). Wisselen herstart het geluid op dezelfde
  plek; tijdens casten vanuit de app laadt de tv opnieuw. Niet: wisselen tijdens casten vanaf de website geldt pas bij
  de volgende titel, en de webspeler op de Chromecast heeft de keuze niet in zijn eigen menu. Tests: backend
  (`audio-mode.test.ts`: opslaan, elke titel, eigen keuze wint, ander account niet, casten), website (`prefs.test.ts`),
  app (`audioMode.test.ts`). Backend 615, frontend 364, app 244 tests; typechecks en lint slagen. Op website, telefoon
  en tv te testen (de app op de echte tv; Kotlin niet veranderd).
- **Metadata altijd vers** (eigenaar 25 okt, na Lupin seizoen 4 zonder stills): een film of serie openen haalt de
  metadata nu elke keer opnieuw op (`FRESH_FOR_MS` 1 minuut in plaats van 1 uur, `fresh-metadata.ts`; die minuut vangt
  alleen gelijktijdig openen en het nog eens vragen van een wachtende pagina op). vidalune.com bewaart antwoorden van TMDB
  10 minuten in plaats van een dag (`TMDB_TTL_MS`, ook voor "niet gevonden"). Mislukt verversen: 10 minuten niet opnieuw
  (was een uur). Trailers blijven een uur. Handmatig vernieuwen slaat de cache van vidalune.com niet over: met 10 minuten
  weinig winst, en elke server zou dan de gedeelde cache kunnen omzeilen. Tests falen op de oude code. Backend 612,
  cloud 209, frontend 363 tests; typechecks en lint slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1995) en beide lockfiles bijgewerkt.
- PR #182 aangemaakt 25 okt op verzoek van de eigenaar ("maak een pr en als alles groen is mag je het mergen");
  automatische voettekst met sessielink meteen weggehaald. Gemerged 25 okt (alle checks groen). Release `v0.19.95`
  gecontroleerd: APK (Kotlin-build geslaagd), `.aab`, beide `.deb`'s, `vidalune-0.19.95-setup.exe` en de
  accountservice-image. Eigenaar: accountservice bijwerken, dan bewaart vidalune.com TMDB-antwoorden 10 minuten.

## Versie 0.19.96 (tv: ondertitelmenu en stijl, sneller spoelen, HLS in de app)

- **Ondertitelmenu in de tv-app komt niet goed in beeld** (eigenaar 25 okt, foto van Lupin S04E05 op de tv: "Ondertiteling
  menu komt niet lekker in beeld en je kan de ondertiteling niet aanpassen"). Gevonden: het menu toonde altijd 9 regels,
  maar een Chromecast met Google TV is 540 hoog; de regel met de focus viel onderaan buiten beeld (witte streep), dus
  kiezen leek niet te werken. Het menu was bijna doorzichtig (de balk eronder scheen door), op Android tekenden de
  "uit"-vinkjes toch grijs, en de ondertitels liepen over het menu. Nu (`TvPlayer.tsx`): zoveel regels als passen
  (`menuRows`/`visibleLines` in `lib/tvRemote.ts`, getest), pijltjes als er meer boven of onder staat, een dicht menu in
  de achtergrondkleur met rand, alleen een vinkje bij de gekozen regel, en ondertitels links van het menu zolang het open
  is. App 246 tests en typecheck slagen. Op de tv te bevestigen.
- **Ondertitelstijl op de tv** (eigenaar 25 okt: "Zet het ondertiteling aanpassen menu altijd boven aan of maak een
  aparte lijst, zodat de kijker makkelijk het kan aanpassen"). Gekozen: een aparte tab **Stijl**, altijd direct rechts
  van Ondertitels (`tvTabs`: Ondertitels, Stijl, Audio). Regels Grootte, Kleur, Achtergrond, Rand en Positie met de
  huidige waarde; OK zet de regel op de volgende waarde (`nextStyleValue`/`STYLE_LINES` in `lib/subtitleStyle.ts`) en
  het menu blijft open, zodat de kijker meteen ziet wat het doet (staat er geen ondertitel in beeld, dan een
  voorbeeldzin links van het menu). Bewaard zoals op de telefoon (toestel en account, `changeStyle`). Tests:
  `subtitleStyle.test.ts`, `tvRemote.test.ts`; app 248 tests en typecheck slagen. Op de tv te bevestigen.
- **Spoelen op de tv reageert pas na een paar seconden** (eigenaar 25 okt: "je ziet wel de +10 of -10 maar dan gebeurt er
  paar seconden niks"). Code nagelopen: bij een omgepakte/omgezette stream (`seek: 'restart'`, de app speelt nog geen HLS)
  start elke sprong een nieuwe stream: eerst opnieuw elk direct adres proberen (HEAD, tot 4 s per adres dat niet
  antwoordt, bv. een Docker-adres, zie "localEndpoints"), dan het keyframe opvragen (FFmpeg op de server), dan FFmpeg
  starten; ondertussen bleven tijd en balk staan en speelde het oude beeld door. Nu: het adres dat al antwoordde wordt
  hergebruikt (`streamFrom(..., reached)` in `lib/playback.ts`, getest), en tijd en balk springen meteen naar het doel met
  de laadcirkel en het oude beeld stopt (`seekingTo` in de speler). Direct afspelen (bestand zoals het is) spoelde al
  meteen; daar is de wachttijd het bufferen van de NAS. Echt snel spoelen bij omgepakte bestanden vraagt HLS in de app
  (Later punt 4: stukjes blijven bewaard, spoelen binnen één stream); voorstel aan de eigenaar. App 249 tests en
  typecheck slagen. Op de tv te bevestigen.
- **HLS in de app** (eigenaar 25 okt: "Bouw het", met 10 % tegoed tot woensdag; in één keer gedaan). Biedt de server
  de stukjes aan (`hlsUrl`: keyframes al bekend, of omgezette video), dan speelt de app (telefoon en tv) die in plaats
  van de live stream (`withHls` in `lib/playback.ts`): de speler spoelt in de lijst zelf (`seek: 'range'`, geen
  keyframe-vraag, geen nieuwe stream), gemaakte stukjes komen meteen terug, ondertitels op de tijd van het bestand
  (offset 0). `contentType: 'hls'` voor de speler; het audiospoor zit in de stukjes zelf (dus niet nog eens in de speler
  kiezen). Speelt de lijst op dit apparaat niet, dan terug naar de live stream vanaf dezelfde plek voor de rest van de
  titel (`withoutHls`, `noHls`). Server ongewijzigd (de stukjes en het cast-token mochten al via het directe adres).
  Casten ongewijzigd (gebruikte al HLS). Een bestand zonder bekende keyframes spoelt de eerste keer nog als voorheen.
  Tests: `playback.test.ts` (lijst en spoelen zonder keyframe-vraag, bestanden en streams zonder stukjes ongemoeid,
  terugval); app 252 tests en typecheck slagen. Op de tv en telefoon te bevestigen (ExoPlayer met onze fMP4-stukjes).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1996) en beide lockfiles bijgewerkt.
- PR #183 aangemaakt 25 okt op verzoek van de eigenaar ("Maak de PR als alles groen is mag je het mergen");
  automatische voettekst met sessielink meteen weggehaald. Gemerged 25 okt (alle checks groen). Release `v0.19.96`
  gecontroleerd: APK (Kotlin-build geslaagd), `.aab`, beide `.deb`'s, `vidalune-0.19.96-setup.exe` en de
  accountservice-image.

## Versie 0.19.97 (Beheer in de app, cast als kaartjes op de telefoon)

- **Beheer-tab in de app** (eigenaar 26 okt, keuze stap 1 en 2): alleen voor beheerders, alleen op telefoon en tablet
  (niet op de tv; `showsAdminTab` in `lib/admin.ts`). Gebruikt de bestaande beheer-API van de server met het token van
  de app, ook buitenshuis via vidalune.com. Tab Beheer (`app/(tabs)/admin.tsx`): servernaam, versie, update beschikbaar,
  hoe lang hij draait, aantallen, processor en schijf, wie er nu kijkt (titel, wie, apparaat, direct/omgepakt/omgezet,
  voortgang; elke 15 s ververst), en de scanner (pauzeren/hervatten, alles scannen). Daaronder schermen
  (`app/admin/*.tsx`, onderdelen in `components/Admin.tsx`): Aanvragen (goedkeuren, afwijzen, annuleren; afwijzen en
  annuleren met bevestiging), Bibliotheken (scannen), Optimalisatie (stoppen, opnieuw starten), Gebruikers (blokkeren
  met bevestiging, weer toelaten, "Mag films en series aanvragen"; jezelf blokkeren kan niet), Meldingen (alles
  gelezen) en Activiteit (laatste 50). Overige instellingen blijven op de website.
- **Aanvragen goedkeuren of afwijzen** bestond nog niet: nieuw `POST /api/admin/seerr/requests/:id/approve|decline`
  (alleen beheerder, Zod, auditlog `seerr.approved`/`seerr.declined`, `SeerrService.decide`). Kent Seerr de aanvraag niet
  meer: 404 en hier "Niet meer in Seerr". Ook op de website (Aanvragen: knoppen Goedkeuren en Afwijzen bij een aanvraag
  die wacht).
- **Cast als kaartjes op de telefoon** (zie "Gemeld tijdens het testen").
- Tests: backend `seerr.test.ts` (goedkeuren/afwijzen, alleen beheerder, alleen die twee acties, weg bij Seerr),
  website `Requests.test.tsx`, app `admin.test.ts`. De schermen van de app hebben geen testomgeving; op de telefoon
  testen. App 258 tests, typecheck en Android-bundel (Hermes-export) slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1997) en beide lockfiles bijgewerkt.
- PR #184 aangemaakt 26 okt op verzoek van de eigenaar ("Maak de PR, mergen doe ik zelf wel"); automatische voettekst met
  sessielink meteen weggehaald. De eigenaar merget zelf.
- PR #184 gemerged 26 okt door de eigenaar. Release `v0.19.97` gecontroleerd: APK, `.aab`, beide `.deb`'s en
  `vidalune-0.19.97-setup.exe`.

## Versie 0.19.98 (crash bij Bibliotheken in de app, voortgang van aanvragen)

- **Crash bij Beheer > Bibliotheken** (zie "Gemeld tijdens het testen"): `app/admin/libraries.tsx` haalt nu de lijst
  uit `{ libraries, mediaRoots }`.
- **Voortgang van het ophalen van een aanvraag** (eigenaar 28 okt: "Samen voegen", met de crashfix). Server
  (`downloadProgress` in `services/seerr.ts`): Seerr's `downloadStatus` (wat Sonarr/Radarr ophalen, niet 4K) wordt één
  voortgang: bytes van alles samen, klaar als de laatste klaar is, status ophalen / wacht / gepauzeerd / probleem
  (`warning`, `failed`, downloadclient weg), aantal bestanden. `requestStatus` geeft die mee; beide lijsten
  (`/api/seerr/requests` en `/api/admin/seerr/requests`) vragen Seerr opnieuw elke 15 s zolang een aanvraag
  goedgekeurd/wordt toegevoegd/deels beschikbaar is (anders elke 5 minuten, hooguit 10 per lijst; voortgang alleen in
  het geheugen) en geven per aanvraag `download` (of null). De details van een titel (`/api/seerr/:type/:id`) ook.
  Website: `DownloadBar` (`components/Discover.tsx`, `lib/download.ts`) in Jouw aanvragen, Alle aanvragen en op de
  pagina van de titel ("Ophalen 42% · nog ~25m", "Wacht op ophalen · 3 bestanden", "Ophalen gepauzeerd", "Probleem bij
  ophalen (80%)"); ververst elke 15 s zolang er iets loopt. App: `DownloadBar` (`components/DownloadBar.tsx`,
  `lib/download.ts`) op het aanvraagscherm (telefoon en tv) en in Beheer > Aanvragen. Een gewone gebruiker heeft in de
  app geen lijst met eigen aanvragen; die ziet de voortgang op de pagina van de titel. Engels en Nederlands; README.
- Tests: backend (samenvoegen, lijsten en details, opnieuw vragen na 15 s, niet eerder, klaar zonder voortgang), website
  (`download.test.ts`, lijst, beheerlijst, pagina), app (`download.test.ts`). Backend 618, frontend 369, cloud 209, app
  260 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen. Op website, telefoon en tv te bevestigen
  met een echte download (Sonarr/Radarr moeten in Seerr gekoppeld zijn).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1998) en beide lockfiles bijgewerkt.
- PR #185 aangemaakt 28 okt op verzoek van de eigenaar ("Maak de PR en als alles groen is mag je het mergen");
  automatische voettekst met sessielink meteen weggehaald. Gemerged 28 okt (alle checks groen). Release `v0.19.98`
  gecontroleerd: APK (Kotlin-build geslaagd), `.aab`, beide `.deb`'s, `vidalune-0.19.98-setup.exe` en de
  accountservice-image.

## Versie 0.19.99 (meldingen in de app in Vidalune-stijl)

- Eigenaar (28 okt, twee foto's van de tv bij het aanvragen van een film: "Dit bericht is nog het standaard Android
  bericht, dit mag ook wel veranderd worden in de vidalune style"; daarna "Bouw het maar"). De vragen en meldingen waren
  Android's eigen `Alert.alert` (17 plekken in 10 bestanden), waarvan de app kleuren, knoppen en focus niet kan zetten.
- Nu een eigen venster: `dialog.alert(titel, tekst, knoppen)` (`lib/dialog.ts`, zelfde aanroep als `Alert.alert`; een
  wachtrij zodat een tweede melding wacht tot de eerste dicht is, en de actie van een knop pas draait als het venster
  dicht is, zodat die meteen een nieuwe vraag kan stellen) en `DialogHost` (`components/Dialog.tsx`, één keer in de
  root-layout): donker vlak met rand en afgeronde hoeken, de hoofdknop (laatste die geen Annuleren is) gevuld grijspaars
  met gloed, Annuleren omlijnd, verwijderen/afwijzen rood. Op de tv heeft de hoofdknop de focus (witte focusrand);
  Terug drukt Annuleren, of de enige knop die er is. Alle 17 aanroepen één op één omgezet; telefoon en tv.
- Leervraag aan de eigenaar gesteld: waarom de wachtrij los van het venster staat (testbaar zonder React Native).
- Tests: `dialog.test.ts` (één tegelijk, standaard OK, knopactie na sluiten, dubbel tikken, nieuwe vraag vanuit een
  actie, Terug en hoofdknop). App 264 tests, typecheck, lint (0 fouten, 4 bekende waarschuwingen) en de Android-bundel
  (Hermes-export) slagen. Het venster zelf op telefoon en tv te bekijken (geen testomgeving voor schermen).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1999) en beide lockfiles bijgewerkt.
- PR #186 aangemaakt 28 okt op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar");
  automatische voettekst met sessielink meteen weggehaald. Gemerged 28 okt (alle checks groen). Release `v0.19.99`
  gecontroleerd: APK (Kotlin-build geslaagd), `.aab`, beide `.deb`'s, `vidalune-0.19.99-setup.exe` en de
  accountservice-image.

## Versie 0.19.100 (beveiliging: alle punten uit de audit van 28 okt)

- Op verzoek van de eigenaar (28 okt: "Bouw het maar, neem de lage punten ook mee"). Elk punt met een test die op de
  oude code faalt, waar dat kan.
- Accountservice: sessiecookie `__Host-vl_session` (eenmalig opnieuw inloggen op vidalune.com); relay-antwoorden met
  CSP `sandbox`, zonder `Domain=` in cookies, elke navigatie (ook `/api/…`) naar app.vidalune.com; `RateLimiter` wist
  niets meer bij veel adressen (IPv6 per /64, alleen verlopen sleutels weg, vol = weigeren) en hooguit 30 inlogpogingen
  per account per uur; hooguit 5 servers per account (`MAX_SERVERS_PER_ACCOUNT`, CEO onbeperkt), 3 nieuwe certificaten
  per server per dag en 40 per week in totaal; account verwijderen wist ook IP/adressen van servers en het e-mailadres
  in `ceo_events`; bug 8: rechten van `ADMIN_EMAILS`/`CEO_EMAILS` pas na bevestigen zodra mail ooit is ingesteld
  (`mail-ever`).
- Server: koppelen met code weg (`/api/auth/pair/*`, websitepagina `/link`); cast-token gekoppeld aan de sessie
  waarmee gecast werd (uitloggen of wachtwoord wijzigen stopt het) en vanaf de tv hooguit 12 uur verlengd; per kijker
  hooguit 3 zware leesrondes tegelijk (`HeavyWork`, 429); tokens uit het foutenlogboek (`redactUrl`); opgeslagen
  sleutel van Seerr/Sonarr/Radarr alleen naar hetzelfde adres; Seerr toont geen titels/seizoenen uit bibliotheken waar
  de kijker niet bij kan ("Dit kan niet aangevraagd worden"); inlogblokkade per account en adres (IPv6 per /64) plus 50
  per account van alle adressen samen, dus geen buitensluiten van de eigenaar; FFmpeg/FFprobe met
  `-protocol_whitelist file`.
- Windows: datamap alleen voor SYSTEM, beheerders en de installerende gebruiker (ook bij bijwerken: oude rechten voor
  Users weg); het icoon leest uit `vidalune.env` alleen Vidalune-instellingen (geen `FFMPEG_PATH`, `NODE_OPTIONS`); firewall
  alleen op privé- en domeinnetwerken. CI-test controleert rechten en firewallprofiel.
- Android: APK met de uploadsleutel ondertekend (zonder sleutel geen APK); is de APK van de vorige release nog met de
  debugsleutel ondertekend, dan bouwt de release toch. **Eenmalig de app verwijderen en opnieuw installeren** (andere
  handtekening). Play-versie ongewijzigd.
- Workflows: geheimen alleen in de stappen die ze gebruiken (ook `DOCKERHUB_TOKEN`); alle acties op een commit vastgezet.
- Pakketten: zod 4.6.7, nodemailer 10.2.1, fastify 5.12.7, fast-uri en node-forge bijgewerkt (`npm audit`: 0 in de
  server/website/accountservice). App-lockfile bijgewerkt; over: zod 3 in Expo's eigen tooling en vitest 3 (alleen
  ontwikkelen, vraagt een major upgrade).
- Niet helemaal op te lossen: aanmelden verraadt of een e-mailadres al een account heeft; kan pas met aanmelden via een
  mail-link, dus pas als mail is ingesteld.
- Backend 623, frontend 366, cloud 215 en app 264 tests; typechecks, lint (0 fouten, 4 bekende waarschuwingen), builds
  en Android-export slagen; tray en installer lokaal gecompileerd (Mono, NSIS).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 2000) en beide lockfiles bijgewerkt.
- PR #187 aangemaakt 28 okt op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar"); automatische
  voettekst met sessielink meteen weggehaald. De Windows-installatietest faalde eerst: `icacls /T` met map-overerving
  (`(OI)(CI)`) liet alle bestanden in de datamap zonder rechten, waarna het icoon na een update `vidalune.env` niet meer
  kon lezen. Nu rechten alleen op de map en `/reset /T` op de inhoud (erft over, herstelt ook oude bestanden); de test
  controleert dat. Daarna alle checks groen; gemerged.

## Versie 0.19.101 (herstel: app bouwt weer)

- Eigenaar (28 okt): "App is niet goed gebuild". Release `v0.19.100`: `.deb`'s, `setup.exe` en de accountservice-image
  wel, maar geen APK en `.aab`. Gradle bouwde de APK met de releasesleutel goed (`BUILD SUCCESSFUL`); daarna faalde de
  nieuwe controlestap zonder melding: de regel die de handtekening in het logboek liet zien zocht naar
  "Signer #1 certificate", en het `apksigner` van de runner schrijft dat blijkbaar anders. Met `pipefail` stopte de stap
  op een `grep` zonder treffer.
- Nu: de uitvoer van `apksigner` wordt in zijn geheel getoond; de stap faalt alleen bij een lege uitvoer of de
  debugsleutel. Lokaal nagebootst met `apksigner` en een eigen en een debugsleutel (slaagt en weigert zoals bedoeld).
  Ook: heeft de vorige release geen APK (zoals 0.19.100), dan bouwt de release de app toch, in plaats van te falen bij
  het overnemen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 2001) en beide lockfiles bijgewerkt.
- PR #188 gemerged 28 okt ("merge het als het groen is"; alle checks groen). Release `v0.19.101` gecontroleerd: APK
  (ondertekend met de uploadsleutel, niet de debugsleutel), `.aab`, beide `.deb`'s, `vidalune-0.19.101-setup.exe` en de
  accountservice-image. De APK van GitHub vraagt eenmalig verwijderen en opnieuw installeren (andere handtekening).

## Versie 0.20.0 (voortgang van ophalen op de pagina van een titel in de bibliotheek)

- Eigenaar (29 okt): "Als iemand een film/serie aanvraagd kan hij zien hoe ver die, kunnen we dat toevoegen op de pagina van
  de desbetreffende film/serie?"; daarna "Bouw het maar". De aanvraagpagina had het al (0.19.98); wat ontbrak was de
  eigen pagina van een titel die al op de server staat: een nieuw seizoen van een serie, of een film die opnieuw wordt
  opgehaald.
- Server: `GET /api/seerr/:type/:id/download` (Seerr-gebruiker, Zod) geeft `{ download }`; één antwoord per titel wordt
  15 s gedeeld (Seerr hooguit eens per 15 s per titel gevraagd), Seerr plat: `null`. `Download` heeft nu `seasons`
  (welke seizoenen, uit `downloadStatus[].episode.seasonNumber` van Sonarr).
- Website: `TitleDownload` (`components/Discover.tsx`) op film- en seriepagina, onder de knoppen; vraagt elke 15 s
  zolang er iets loopt, anders elke minuut (zodat een seizoen dat start terwijl de pagina open is verschijnt). De balk
  zegt ook welk seizoen ("Seizoen 3 · Ophalen 42%"), ook in de lijsten van aanvragen.
- App (telefoon en tv): `useTitleDownload` (`components/DownloadBar.tsx`) op film- en seriescherm; op de tv boven de
  knoppen. `MovieDetail.tmdbId` toegevoegd aan de app-typen (de server gaf het al).
- Versie 0.20.0 in alle `package.json`'s, `app/app.json` (versionCode 20000, nieuwe formule in `android.yml`, zie
  "Stand van zaken") en beide lockfiles.
- Tests: backend (seizoenen, gedeeld antwoord, klaar, Seerr plat, ongeldige invoer, niet zonder Seerr-toegang), website
  (serie met seizoen, film, niets zonder ophalen of zonder Seerr), app (`downloadLine` met seizoenen). Backend 624,
  frontend 369, cloud 215, app 265 tests; typechecks, lint (0 fouten, 4 bekende waarschuwingen) en de website-build
  slagen. Op website, telefoon en tv te bevestigen met een echte download.
- PR #189 aangemaakt 29 okt op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar"); automatische
  voettekst met sessielink meteen weggehaald. Gemerged 29 okt (alle checks groen). Release `v0.20.0` gecontroleerd: APK
  (uploadsleutel, versionCode 20000), `.aab`, beide `.deb`'s, `vidalune-0.20.0-setup.exe` en de accountservice-image.
- Eigenaar (29 okt): "Oke alles geupdated" (server, accountservice en app op 0.20.0). Daarna bevestigd: "Het werkt op de
  mobiel, tv en website".

## Versie 0.20.1 (tv: omlaag in één beweging; opslag van de bibliotheek; overal dezelfde tekens)

- Op verzoek van de eigenaar ("Bouw het maar", 29 okt); de drie punten staan onder "Gemeld tijdens het testen".
- **Tv-startscherm** (`TvHome`): geen `ScrollView` meer; de rijen staan in één vlak (`Animated.View`, `translateY`) dat
  met de native driver in 420 ms (`Easing.bezier(0.25, 0.1, 0.25, 1)`) naar `rowScroll` schuift. Android schuift niets
  vooraf, dus één beweging per druk; een nieuwe druk gaat verder vanaf waar het vlak is. Pagina ziet er hetzelfde uit.
  `glideTo` weg uit `modules/vidalune-tv` (TypeScript en Kotlin). Op de Chromecast te bevestigen.
- **Opslag**: server `mediaDisks` in `/api/admin/dashboard` (`StorageService.mediaDisks`: één per schijf via
  `stat().dev`, met de bibliotheken erop; onleesbare map weggelaten; zelfde drempels als de datamap). App (Beheer-tab):
  kaart Opslag met "Vidalune-opslag" en "Bibliotheek: Films, Series" (`storageMeters` in `lib/admin.ts`); website
  (Dashboard > Opslag): zelfde namen, één balk per schijf in plaats van per bibliotheek, en een waarschuwing per
  bijna volle bibliotheekschijf (`StorageWarning` met `names`). Geen "HDD"/"SSD" (eigenaar).
- **Tekens op posters** (website, app en tv gelijk): groen rondje met vinkje rechtsboven als het op de server staat
  (`HereMark`, op de tv 32 pt), statuslabel onderaan in de kleur van de website (`StatePill`, `requestTone`) met een
  donkere ondergrond (ook op de website), niets als het aan te vragen is. Scheidingslijn "Catalogus ontdekken" boven de
  catalogusrijen op Home (`CatalogBoundary`, telefoon en tv). `TvTile.badge` vervangen door `here`/`state`.
- Tests: backend (één schijf met beide bibliotheken, weggevallen map weg), website (waarschuwing met namen; Opslag met
  één balk per schijf, faalt op de oude code), app (`storageMeters`, `requestTone`, `discoverTile`). Backend 625,
  frontend 371, cloud 215, app 267 tests; typechecks, lint (0 fouten, 4 bekende waarschuwingen), website-build en de
  Android-bundel (Hermes-export) slagen.
- Versie 0.20.1 in alle `package.json`'s, `app/app.json` (versionCode 20001) en beide lockfiles.
- PR #190 aangemaakt 29 okt op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar"); automatische
  voettekst met sessielink meteen weggehaald. Gemerged 29 okt (alle checks groen). Release `v0.20.1` gecontroleerd: APK,
  `.aab`, beide `.deb`'s, `vidalune-0.20.1-setup.exe` en de accountservice-image. Op de Chromecast te bevestigen: omlaag
  op het startscherm in één beweging.
- Eigenaar (29 okt): "Alles staat nu goed" (server, accountservice en app op 0.20.1).

## Versie 0.20.2 (ondertitel niet meer meteen "kon niet geladen worden"; terug naar het tv-startscherm zonder schuiven; Terug-knop in de tv-speler)

- Op verzoek van de eigenaar ("Bouw het maar", 29 okt); de twee punten staan onder "Gemeld tijdens het testen".
- **Ondertitel bij het starten** (app, telefoon en tv): `subtitleRequest` (`lib/playback.ts`) haalt de ondertitel pas op als
  bekend is waar de stream vandaan komt (`mediaEndpoint`: `undefined` = nog niet bekend, `null` = geen direct adres, via
  de API). Tot dan wacht de speler; duurt het langer dan 0,6 s, dan "Ondertitel laden…". Een nieuwe titel opent een nieuwe
  speler (`key`), dus het adres van de vorige titel wordt nooit gebruikt.
- **Terug naar het tv-startscherm** (`TvHome`): `returnGate` (`lib/tvHome.ts`): zolang een ander scherm erboven ligt en
  0,8 s na terugkomen (`useFocusEffect`) volgt het startscherm de focus niet; daarna één keer zonder animatie naar de rij
  met de focus. Op de Chromecast te bevestigen.
- **Terug-knop in de tv-speler niet te zien als gekozen** (eigenaar 30 okt: "er is totaal geen indicatie of je op de terug
  button staat"; het pijltje linksboven naast de titel; "Bouw het maar"). In de code werd hij wit en 10 % groter, maar
  de eigenaar zag geen verschil. Nu met de focus ook een witte ring eromheen en het woord "Terug" ernaast (`TvPlayer`).
  Zonder testomgeving voor schermen; op de tv te bevestigen. Ziet hij nog niets, dan een foto vragen (dan zit het ergens
  anders).
- Tests: `subtitleRequest` (nog niet bekend: niets; geen direct adres: via de API met token; direct: met cast-token),
  `returnGate` (weg, terug, wachttijd, opnieuw weg vóór het einde). App 269 tests; typechecks, lint (0 fouten, 4 bekende
  waarschuwingen), versietests en de Android-bundel (Hermes-export) slagen.
- Versie 0.20.2 in alle `package.json`'s, `app/app.json` (versionCode 20002) en beide lockfiles.
- PR #191 aangemaakt 30 okt op verzoek van de eigenaar ("Doe maar"); automatische voettekst met sessielink meteen
  weggehaald. Gemerged 30 okt door de eigenaar (alle checks groen). Release `v0.20.2` gecontroleerd: APK, `.aab`, beide
  `.deb`'s, `vidalune-0.20.2-setup.exe` en de accountservice-image. Op de tv te bevestigen: ondertitel bij het starten,
  terug naar het startscherm, Terug-knop in de speler.

## Versie 0.20.3 (tv-speler: ↑ naar de Terug-knop)

- Eigenaar (30 okt, twee foto's van de tv-speler op 0.20.2: "als ik naar boven ga staat die er boven [...] en dan gaat ie
  weer naar beneden als ik naar boven wil gaan niet naar de terug knop linksboven"; daarna "Bouw het"). Oorzaak: ↑ vanaf
  de knoppenrij verborg de bediening (wens van 22 okt); bij pauze bleef de balk staan zonder iets gekozen, en de
  Terug-knop was alleen te bereiken met ← vanaf de eerste knop. Nu (`pressKey` in `lib/tvRemote.ts`): ↑ vanaf elke knop
  gaat naar de Terug-knop linksboven; daar verbergt ↑ (of Terug) de bediening, ↓ of → gaat terug naar dezelfde knop.
  ↓ vanaf de rij verbergt de bediening; ← vanaf de eerste knop gaat ook nog naar Terug.
- Tests: `tvRemote.test.ts` (↑ naar Terug en ↓ terug naar dezelfde knop, faalt op de oude code; ↓ verbergt). App 270
  tests, typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen. Op de tv te bevestigen.
- Versie 0.20.3 in alle `package.json`'s, `app/app.json` (versionCode 20003) en beide lockfiles.
- **Ondertitelgrootte op de tv apart** (eigenaar 30 okt: "als ik de ondertiteling grootte aanpas op de TV dan verandert
  hij ook op de PC dat is iets wel apart moet blijven want een tv is groter"). Oorzaak: één stijl per account
  (`pref_subtitle_style`) voor website, telefoon en tv-app. Nu heeft de tv-app een eigen stijl bij het account
  (`pref_subtitle_style_tv`, migratie `0030_subtitle_style_tv`, `subtitleStyleTv` in `/api/account/preferences`, Zod
  zoals de gewone stijl); de app kiest het veld met `accountStyleField(TV)`. Website en telefoon blijven de gewone stijl
  gebruiken, casten ook (de telefoon of website stuurt zijn stijl mee, met de stand Tv-standaard). Zonder eigen tv-stijl
  houdt de tv wat hij op het toestel had. Let op: de grote maat die de tv eerder in de gedeelde stijl zette, staat nog
  op de pc; daar één keer terugzetten. Tests: backend (los van elkaar opslaan, wissen, ongeldig), app
  (`accountStyleField`). Backend 626, app 271 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen.
- **Intro- en aftitelingherkenning beter** (eigenaar 30 okt: "We moeten de intro en outro detectie echt verbeteren";
  daarna "Maak eerst de punten die jij benoemt hebt, dan hebben we de meeste getackeld en daarna kijk ik of er verbeter
  punten zijn"). Drie van de vier genoemde zwakke plekken gebouwd (`DETECTION_VERSION` 5, alles wordt opnieuw bekeken;
  handmatige correcties blijven):
  1. **Randen van de intro met het beeld**: na de geluidsherkenning leest de server 6 s beeld rond elke rand (2 beeldjes
     per seconde) en vergelijkt dat met de 2 dichtstbijzijnde afleveringen met een intro (`pictureEdge` in `visual.ts`,
     `refineIntros` in `detector.ts`; grof 8×8-raster per beeldje, `frameDiff`). Waar het gedeelde beeld begint/stopt,
     ligt de rand. Nooit meer dan 3 s langer overslaan dan het geluid zei; zonder duidelijk beeld blijft de rand van het
     geluid. Alleen met beeldanalyse aan.
  2. **Aftiteling in beeld**: niet meer alleen tekst op donker, ook op een effen achtergrond van elke kleur (en donkere
     letters op wit); zonder zo'n achtergrond ook regels tekst over het beeld zelf (`overlay`: minstens 30 s, 70 % van de
     beeldjes, altijd `medium`, en nooit boven een zekere (`high`) aftiteling uit terugkerende muziek). Opgeslagen
     beeldresultaten worden opnieuw berekend zonder het geluid opnieuw te lezen (`EXTRAS_VERSION`).
  3. **Weinig afleveringen**: een seizoen met minder dan 4 afleveringen vergelijkt ook met de laatste afleveringen van
     het vorige en de eerste van het volgende seizoen (hun opgeslagen afdrukken; `neighbours`, `OUTSIDE_WHEN_FEWER`).
     Een eigen intro van een seizoen past niet op een ander, dus geen valse match. Wordt het naburige seizoen later
     geanalyseerd, dan krijgt het korte seizoen nog een keer een kans (`revisitNeighbours`).
  4. Niet gebouwd: een intro die elke aflevering anders klinkt is niet aan het geluid te herkennen; hoofdstukken, een
     correctie met de hand of gedeelde herkenning helpen dan nog (uitgelegd aan de eigenaar).
  Tests: beeldranden (te vroeg, te laat, begrensd, ander beeld: niets), kaarten op kleur/wit, tekst over beeld (ook met
  echte FFmpeg-video), overlay tegen zekere muziek, naburig seizoen (los en via de dienst), rand met het beeld via de
  dienst; de nieuwe falen op de oude code. Backend 640, frontend 371 tests; typechecks en lint (0 fouten, 4 bekende
  waarschuwingen) slagen. Op echte afleveringen te bevestigen; de eigenaar kijkt daarna naar verbeterpunten.
- **Intro-correcties naar het CEO Control Center** (eigenaar 30 okt: "pagina waar je de intro etc kan aanpassen dat wil
  ik niet meer beschikbaar hebben voor de beheerder dat moet verhuist worden naar de CEO control center [...] het moet
  ergens opgeslagen worden en verzonden naar de control center zodat andere mensen er ook gebruik van kunnen maken").
  Keuzes eigenaar: delen altijd aan voor gekoppelde servers (afwijking van "externe diensten opt-in", privacybeleid
  bijgewerkt); CEO-correcties gaan altijd voor; oude handmatige correcties gaan mee als voorstel en blijven op die
  server gelden tot de CEO iets anders zet; detectie aan/uit en beeldanalyse blijven bij de beheerder (Beheer >
  Onderhoud). Gebouwd met drie agents (accountservice, server, website):
  - Accountservice: `detection_overrides` (één correctie per aflevering, soort en versie = lengte ±2 s) en
    `detection_titles` (serienamen via TMDB), migratie `0018_detection_overrides`; het seizoensprofiel geeft
    `overrides` mee; CEO-API `/api/ceo/detection` (lijst, seizoen, PUT/DELETE per aflevering; Zod, alleen CEO,
    ceo_events). Control Center: "Intro's en aftiteling" onder Algemeen met zoeken, open voorstellen van beheerders
    ("Overnemen") en eigen correctie (m:ss of seconden). Privacybeleid: sectie Intro's en aftiteling.
  - Server: delen zodra de server gekoppeld is (geen instelling `sharedDetection` meer; registreert zich er niet voor);
    `overridesFor` zet een correctie met `high` boven alles, ook boven een lokale handcorrectie (alleen dat deel; de
    rest van die handcorrectie blijft); weggehaalde correctie: het deel wordt losgelaten en opnieuw geanalyseerd.
    Profielen en `syncAll` elke 6 uur (was 12/24). Beheer-routes `/api/admin/segments*` weg (`routes/segments.ts`); de
    CLI `vidalune intros` blijft.
  - Website: pagina Beheer > Intro's en aftiteling weg (`/admin/intros` stuurt door naar Onderhoud); de twee
    schakelaars op Onderhoud met uitleg over het delen.
  - Tests: van de weggehaalde pagina en routes weg (testten alleen die code), nieuwe voor CEO-API/pagina, delen,
    overrides en doorsturen. Backend 643, frontend 369, cloud 221, app 271 tests; typechecks, build en lint (0 fouten,
    4 bekende waarschuwingen) slagen. Na de release: accountservice bijwerken (anders geen correcties in het Control
    Center).
- **Tussenvorm voor intro-correcties** (eigenaar 30 okt vroeg "Is dit trouwens een slim idee? dit weghalen van de
  beheerder?"; nadelen besproken: beheerders konden niets meer melden, alles via de CEO, niet-gekoppelde servers geen
  uitweg, wachten, delen zonder keuze; daarna "Ja doe jouw advies maar, heb je een midden weg"). Gebouwd met twee
  agents (server, website), accountservice/README zelf:
  - Beheer > Intro's en aftiteling is terug: een handcorrectie geldt meteen voor de eigen server en gaat (bij delen)
    als voorstel naar vidalune.com; een CEO-correctie gaat altijd voor en heeft nu een eigen bron `central` (pagina:
    "Vidalune", met uitleg). Routes `/api/admin/segments*` terug; status telt `central`.
  - Delen standaard aan, uit te zetten: nieuwe instelling `shareDetection` (standaard aan; nieuwe sleutel omdat oude
    installaties `sharedDetection=false` hadden) op Beheer > Onderhoud. Uit: de server stuurt niets, maar haalt wel
    correcties en wat anderen eens zijn op. Privacybeleid en README aangepast; werkafspraak opt-in daarmee weer
    gerespecteerd (opt-out met uitleg).
  - Niet gebouwd (eventueel later): knop "Intro klopt niet" voor kijkers.
  - Backend 646, frontend 376, cloud 221, app 271 tests; typechecks, build en lint (0 fouten, 4 bekende
    waarschuwingen) slagen.
- **Knop "Intro klopt niet" voor kijkers** (eigenaar 30 okt: "Bouw het maar en push het naar de PR", na het aanbod).
  Gebouwd met vier agents (server, accountservice, website, app) op één vast contract:
  - Server: `POST /api/episodes/:id/segment-report` (`kind`, `problem`: starts-early/starts-late/ends-early/ends-late/
    not-there/missing, `position`; Zod strikt, bibliotheektoegang, 10 per uur, één open per gebruiker+aflevering+soort),
    tabel `segment_reports` (migratie `0031_segment_reports`), meldingstype `segmentReport` voor beheerders, open
    meldingen per aflevering in de beheer-API, `POST /api/admin/segments/reports/:id/resolve` (auditlog); een correctie
    of opnieuw analyseren sluit ze. Met delen aan gaan de aantallen per aflevering/versie/soort/probleem (zonder wie)
    als `complaints` mee naar vidalune.com.
  - Accountservice: `detection_complaints` (migratie `0019_detection_complaints`); Control Center: kolom Meldingen en
    per rij "Kijkers melden: 3× begint te vroeg".
  - Website: in het menu van de speler (alleen afleveringen) een venster met soort en probleem; beheerpagina toont en
    handelt meldingen af; meldingsinstelling en auditlabel.
  - App: telefoon via het menu van de speler, tv als laatste regel van de tab Audio (`lib/segmentReport.ts`), met
    `dialog.alert`.
  - Backend 651, frontend 387, cloud 225, app 275 tests; typechecks, build en lint (0 fouten, 4 bekende
    waarschuwingen) slagen. Op website, telefoon en tv te bekijken.
- PR #192 aangemaakt 30 okt op verzoek van de eigenaar ("Bouw het maar en push het naar de PR"); automatische voettekst
  met sessielink meteen weggehaald. De eigenaar merget zelf.
- PR #192 gemerged 31 okt door de eigenaar. CI op `main` faalde daarna op één test die niets met 0.20.3 te maken heeft
  (`hls.test.ts`, rusten op Windows; op de PR groen): de test keek na 0,4 s zonder nieuw stukje al of FFmpeg gestopt
  was, op een trage runner te vroeg. Nu pas na 2 s zonder nieuw stukje; lokaal ook onder volle processorbelasting groen.
  Alleen de test veranderd, dus geen nieuwe versie nodig. De releaseketen (Docker, Debian, app, Windows) hangt niet aan CI.
- Release `v0.20.3` (31 okt): eerst alleen de `.deb`'s. De Android-build van de merge van #192 werd halverwege de
  APK-build afgebroken (geannuleerd, niet door een fout); daardoor ontbraken APK, `.aab` en `setup.exe`, en ging de app
  niet naar Play. De build van #193 kon niets aanhangen (`v0.20.3` wijst naar de commit van #192). De afgebroken build
  opnieuw gestart (31 okt); geslaagd: APK, `.aab` en `vidalune-0.20.3-setup.exe` staan bij de release en het `.aab` ging
  naar de interne test van Play. Release `v0.20.3` daarmee compleet. Les: wacht met de volgende merge tot de release van
  de vorige compleet is (de volgende release neemt de APK van de vorige over als de app niet verandert).
- Eigenaar (30 okt): "wacht met pushen zodat we meerdere dingen kunnen toevoegen als ik die tegenkom". Nieuwe punten
  komen in 0.20.3 en blijven lokaal tot hij zegt dat het klaar is; daarna pas pushen en de PR.

## Versie 0.20.4 (recapherkenning beter)

- Op verzoek van de eigenaar (31 okt: "Bouw het maar, alle punten"); de vijf punten staan onder "Gemeld tijdens het
  testen". `DETECTION_VERSION` 6: alles wordt opnieuw bekeken (handmatige correcties blijven).
  1. **Vorig seizoen**: de eerste afleveringen van een seizoen zoeken ook in de laatste 2 afleveringen van het seizoen
     ervoor (`PREVIOUS_SEASON_SOURCES`, `previousSeasonEnd` in `detector.ts`, `previous` in `detectSeason`); die worden
     zo nodig één keer helemaal gelezen. Van elk seizoen blijven de hele afdrukken van de laatste 2 afleveringen
     bewaard (was 1).
  2. **Verder terug**: 6 vorige afleveringen in plaats van 4 (`RECAP_SOURCES`).
  3. **Muziek of verteller over een fragment**: rond de gevonden fragmenten (±30 s) een tweede, ruimere ronde
     (`LOOSE_MAX_BITS` 11,5 in plaats van 10,5), maar een stuk telt alleen als ongeveer 4 s ervan het eens is over waar
     het vandaan komt (`LOOSE_WINDOWS` 8). Met proeven afgesteld: kortere stukken op deze grens kwamen ook voor tussen
     muziek die niets met elkaar te maken heeft. Niet gebouwd: fragmenten met het beeld vergelijken; daarvoor moet de
     server het beeld van 6 hele afleveringen per aflevering lezen, uren werk op de Athlon (aan de eigenaar uitgelegd).
  4. **Randen met het beeld** (alleen met beeldanalyse aan): begin en einde naar de dichtstbijzijnde beeldwissel binnen
     3 s (`cutNear` in `visual.ts`, `refineRecaps` in `detector.ts`); volgt de intro binnen 3 s, dan eindigt de recap
     op het begin van de intro.
  5. **"Previously on"-kaart**: zwart, een titelkaart of tekst over het beeld tot 45 s vóór het eerste fragment hoort
     bij de recap; die begint dan op 0:00 (`isTitleLeadIn`).
- Tests: muziek over de fragmenten, 5 afleveringen terug, première met de finale van het vorige seizoen (los en via de
  dienst, met titelkaart en beeldwissel), `cutNear`, `isTitleLeadIn`; de nieuwe falen op de oude code. De bestaande
  test "alleen de laatste aflevering houdt zijn hele afdruk" aangepast naar de laatste twee. Backend 657, frontend 387,
  cloud 225, app 275 tests; typechecks, build en lint (0 fouten, 4 bekende waarschuwingen) slagen. Op echte
  afleveringen te bevestigen.
- Versie 0.20.4 in alle `package.json`'s, `app/app.json` (versionCode 20004) en beide lockfiles. De app verandert niet
  (alleen het versienummer), dus de release neemt de APK en het `.aab` van 0.20.3 mee.
- PR #194 aangemaakt 31 okt op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar"); automatische
  voettekst met sessielink meteen weggehaald. Gemerged 31 okt (alle checks groen), pas nadat release `v0.20.3` compleet
  was. Release `v0.20.4` gecontroleerd: beide `.deb`'s, APK en `.aab` van 0.20.3 (app niet veranderd),
  `vidalune-0.20.4-setup.exe` en de accountservice-image.

## Versie 0.20.5 (sneller aanvoelen: app, relay, website)

- Op verzoek van de eigenaar (12 nov: "Maak punt 1 tot 5"); de punten staan onder "Gemeld tijdens het testen".
  1. **App stapt over naar een sneller adres**: komt de app naar voren of is de telefoon weer online, dan probeert hij
     de adressen die vóór het huidige in de lijst staan (thuisnetwerk, direct; `fasterAddresses`, 2,5 s) en gaat daar
     verder (`session.tsx`). `findReachable` vraagt alle adressen tegelijk; het vroegste in de lijst wint, en een adres
     dat hangt houdt de rest hooguit 1,5 s op (was tot 6 s per adres na elkaar). Na de overstap laden lijsten en
     posters één keer opnieuw (ze zijn per adres bewaard).
  2. **Relay zet verzoeken in de rij** in plaats van 503 boven 64 tegelijk (`waiting` in `cloud/src/relay.ts`: hooguit
     512, 10 s). De test bevestigt de fout op de oude code (90 grote antwoorden tegelijk: 503's). Website en app vragen
     een mislukte poster na 1,5 s één keer opnieuw voor het tekstvlak komt (`Artwork`).
  3. **Openingsscherm** blijft alleen de eerste keer in een tabblad minstens 0,9 s; bij verversen gaat het weg zodra de
     pagina klaar is (`sessionStorage`, `splash.ts`).
  4. **Titel meteen**: website haalt de pagina van een film/serie vooraf op als de muis 0,2 s op het kaartje rust en
     meteen bij indrukken of toetsenbordfocus (`useTitlePrefetch`), en toont tijdens het laden titel, poster en
     achtergrond uit het kaartje (`DetailLoading`, `lib/preview.ts`). App: `openCard` bewaart wat het kaartje toont en
     `DetailSkeleton` laat het zien (telefoon en tv). Alleen `PosterCard`; Verder kijken en catalogustitels nog niet.
  5. **Eerste script** 610 → 395 kB (182 → 115 kB gzip): Inloggen, Setup, Aanvragen, aanvraagpagina, Account, Genres en
     de rijpagina in eigen bestanden, opgehaald in een rustig moment na het eerste scherm; hls.js wordt gevraagd zodra
     de speler opent. Collecties blijft in het eerste script (`CollectionPicker` gebruikt het formulier).
- Tests: app (`reconnect.test.ts`, `preview.test.ts`), accountservice (wachtrij; faalt op de oude code), website (poster
  opnieuw, vooraf ophalen, laadscherm, openingsscherm na verversen). Backend 657, frontend 394, cloud 226, app 280
  tests; typechecks, build en lint (0 fouten, 4 bekende waarschuwingen) slagen. De schermen van de app en de overstap
  naar een sneller adres op telefoon en tv te bevestigen (buitenshuis openen, thuis terugkomen).
- Versie 0.20.5 in alle `package.json`'s, `app/app.json` (versionCode 20005) en beide lockfiles. De app verandert, dus
  de release bouwt de APK en het `.aab`. Na de release ook de accountservice bijwerken (wachtrij in de relay).
- PR #195 aangemaakt 12 nov op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar"); automatische
  voettekst met sessielink meteen weggehaald. De check `test` faalde eerst op `ffprobe.test.ts` (HDR10 als SDR gelezen),
  niet door deze versie (server niet veranderd; lokaal met FFmpeg 6.1 groen): de runner heeft een nieuwere FFmpeg, die
  de kleurgegevens van de beeldjes neemt en de losse uitvoeropties negeert, dus het testbestand was niet als HDR
  gemerkt. Het testbestand zet de kleurgegevens nu ook op de beeldjes (`setparams`) en in x265 zelf. Alleen de test
  veranderd; echte HDR-bestanden zijn al goed gemerkt.
  Daarna alle checks groen; gemerged 12 nov. Release `v0.20.5` gecontroleerd: APK en `.aab` van 0.20.5 (Android-build
  geslaagd), beide `.deb`'s en `vidalune-0.20.5-setup.exe`; CI op `main` groen.

## Versie 0.20.6 (server openen vanaf vidalune.com: nooit meer het directe adres)

- Op verzoek van de eigenaar (13 nov: "Bouw het maar"); de oorzaak staat onder "Gemeld tijdens het testen".
- `cloud/web/open.js` (nieuw, ES-module, `open.d.ts` voor de tests): `pageAddresses` laat alleen adressen over waar de
  webinterface kan openen: nooit het directe adres en de thuisnetwerk-adressen (alleen media met token, `/sso` daar
  geeft altijd 401), en de relay alleen als die verbonden is. `waitForRelay` vraagt de server tot 5 keer opnieuw op
  (elke 2 s) als de relay net weg is (server herstart of bijgewerkt), en opent dan alsnog via de relay.
- `account.js` (nu `type="module"` in `index.html`): `openServer` wacht eerst op de relay, kiest daarna alleen uit
  `pageAddresses`, en antwoordt niets dan geldt "… is nu niet bereikbaar. Staat hij aan?" in plaats van een kale
  foutpagina. Het automatisch openen op app.vidalune.com toont bij een fout de lijst met die melding. De app is niet
  veranderd (`findServer` eist al een geldig antwoord).
- Tests: `cloud/test/open-server.test.ts` (adressen, wachten op de relay, opgeven na 5 keer, pagina als module) en
  `/_vl/open.js` in `relay.test.ts`. Backend 657, frontend 394, cloud 230, app 280 tests; typechecks en lint (0 fouten,
  4 bekende waarschuwingen) slagen. In de browser te bevestigen: Vidalune openen vlak na een herstart van de server.
- Versie 0.20.6 in alle `package.json`'s, `app/app.json` (versionCode 20006) en beide lockfiles. De app verandert niet,
  dus de release neemt de APK en het `.aab` van 0.20.5 mee. Na de release de accountservice bijwerken.
- PR #196 aangemaakt 13 nov op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar"); automatische
  voettekst met sessielink meteen weggehaald. Gemerged 13 nov (alle checks groen). Release `v0.20.6` niet automatisch
  gevolgd (afspraak 12 nov); controleren als de eigenaar erom vraagt.

## Versie 0.20.7 (geen grafische encoder die de stream niet in stukjes kan knippen)

- Op verzoek van de eigenaar (17 nov: encoder stond op Automatisch, "je mag bouwen"); oorzaak onder "Gemeld tijdens
  het testen" (bufferen met de grafische encoder).
- `detectEncoders` (`backend/src/playback/transcode.ts`) test elke encoder nu zoals HLS hem gebruikt: 3 s testbeeld,
  `-g 100000` (`HLS_KEYFRAME_FREE`, gedeeld met `hlsArgs`), keyframes afgedwongen op 1 en 2 s, een stukje per keyframe.
  Komen er geen 3 stukjes, dan geldt de encoder als niet bruikbaar (`noKeyframes` in de status, waarschuwing in het
  logboek) en kiest Automatisch de volgende (uiteindelijk de processor). NVENC krijgt `-forced-idr 1` (een afgedwongen
  keyframe is anders geen IDR en knipt geen stukje). Beheer > Afspelen toont "werkt, maar kan de stream niet in
  stukjes knippen". README bijgewerkt.
- Tests: encoder die één stukje maakt wordt niet gebruikt (faalt op de oude code), NVENC met `-forced-idr`, echte
  FFmpeg met libx264 maakt de stukjes; website toont de reden. Backend 660, frontend 395, cloud 230, app 280 tests;
  typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen. Op de server van de eigenaar te bevestigen: na de
  update "Hardware opnieuw controleren" en kijken wat er bij de grafische encoder staat.
- Live omzetten op de processor met `superfast` in plaats van `veryfast` (`encodeArgs('software')`), zoals de optimizer
  al deed: ruim minder rekenwerk, zodat een kleine server vooruit kan werken. Aanleiding (17 nov): de server van de
  eigenaar heeft nooit een grafische encoder gehad (logboek: altijd "software"; `/dev/dri` bestaat maar kan geen H.264
  maken). Een 1080p-HEVC-omzetting gebruikte de hele processor (~170 %) en haalde geen echte tijd. Geen achtergebleven
  FFmpeg (eigenaar: stopt na het sluiten). Eigenaar raakte gefrustreerd door de vele verkeerde vermoedens; voortaan
  eerst meten (`docker top`) en dan pas een oorzaak noemen. Test: preset is `superfast`.
- Versie 0.20.7 in alle `package.json`'s, `app/app.json` (versionCode 20007) en beide lockfiles. De app verandert niet.
- **Ondertitel van OpenSubtitles verschijnt niet meteen** (eigenaar 17 nov: "wilt nooit inladen"; na opnieuw afspelen wel;
  "Bouw het maar"). Oorzaak: via app.vidalune.com krijgen video en ondertitels bij het starten het directe adres met token
  (`selectDirectPlayback`), maar een net opgehaalde ondertitel werd met zijn kale pad (`/api/online-subtitles/<id>.vtt`)
  toegevoegd; de browser vroeg hem via vidalune.com op en de relay weigert ondertitels (409). Nu krijgt hij hetzelfde
  adres als de stream (`onPlaybackEndpoint` in `lib/player.ts`, `addSubtitle` in `Player.tsx`). Ook: verwijderen las het
  id uit de URL en brak bij een URL met token. Test `onPlaybackEndpoint`; frontend 397 tests, typecheck en lint slagen.
  Langzaam na opnieuw afspelen: eigenaar (17 nov) denkt dat het kwam doordat de hele serie nog geladen werd; geen
  aparte fout.
- PR #197 aangemaakt 17 nov op verzoek van de eigenaar ("Maak de pr"); automatische voettekst met sessielink meteen
  weggehaald. De eigenaar merget zelf (geen toestemming om te mergen gegeven).
  Gemerged 17 nov op verzoek van de eigenaar ("Merge het"; alle checks groen). Bijwerken: de server (velyx, encoder en
  `superfast`) en de accountservice (app.vidalune.com levert de website mee, dus de ondertitelfix). Release niet gevolgd.
- Eigenaar (17 nov) meldt ook: FFmpeg draait veel terwijl er niets speelt, en dezelfde serie ging 's ochtends goed en
  hapert nu. Vermoedelijk de intro-/recapherkenning (zie "Gemeld tijdens het testen"): die wacht alleen tussen twee
  leesrondes op kijkers, en sinds 0.20.4 leest één ronde soms een hele aflevering van het vorige seizoen (minuten).
  Voorstel aan de eigenaar om in 0.20.7 mee te nemen; nog niet gebouwd.
  `docker top` (17 nov) liet iets anders zien: één FFmpeg op 183 %, de HLS-omzetting voor het afspelen zelf (The
  Mentalist S01E16, 1080p x265 → libx264 veryfast, vanaf 27:08, 4 minuten oud), geen achtergrondwerk. Een 1080p-HEVC
  omzetten op de processor van de Athlon (2 cores) haalt vermoedelijk geen echte tijd, dus de speler buffert; de
  omzetting stopt 3 minuten na het laatste verzoek (`IDLE_MS`). Gevraagd: op welk apparaat vanochtend en nu (de tv-app en
  Chromecast spelen HEVC direct, de browser niet), en of de server een grafische kaart heeft (`/dev/dri`).
  **Oorzaak gevonden door de eigenaar (17 nov):** een gecrashte game liet Brave in de war; na een herstart van Brave
  was het haperen weg. Vermoedelijk viel de hardware-videodecodering van de browser weg, meldde Brave geen HEVC meer
  en moest de server elke aflevering omzetten (te zwaar voor de Athlon). Geen fout in Vidalune. De server heeft nooit
  een grafische encoder gehad (alleen een oude Radeon, `/dev/dri`, geen H.264-encoder). Eigenaar zette `cpupower`
  op performance (crontab `@reboot`) en `cpu_shares` 2048 voor velyx (in compose zetten om een update te overleven).
  0.20.7 (`superfast`, encodertest) blijft nuttig; PR #197 staat open.

## Versie 0.20.8 (correctie van een opgehaalde ondertitel onthouden)

- Eigenaar (18 nov): "De ondertitelingen die je ophaalt lijkt niet gelijk te lopen ik moet die zelf de hele tijd
  aanpassen"; daarna "Bouw het maar". In de code geen verschuivingsfout gevonden (offset en vingerafdruk van het
  bestand kloppen); een ondertitel zonder "Gemaakt voor dit bestand" hoort bij een andere versie. Wat wel misging: de
  correctie (`subDelay`, Synchronisatie in het ondertitelmenu) stond alleen in de speler en begon elke keer op 0.
- Nu bewaart de server de correctie bij de opgehaalde ondertitel (`online_subtitles.delay_sec`, migratie
  `0032_subtitle_delay`; `PUT /api/online-subtitles/:id/delay`, Zod strikt, -600 tot 600 s op 0,1 s, ingelogd en met
  toegang tot de bibliotheek). Hij geldt voor iedereen die dat bestand met die ondertitel kijkt. De lijst geeft `delay`
  mee. Het bestand (`/api/online-subtitles/:id.vtt`) krijgt de correctie erin voor wie hem niet zelf toepast (app,
  tv-app, casten; dan `no-cache`); de website vraagt `delay=0` en schuift zelf. Website: een opgehaalde ondertitel
  start op de bewaarde correctie, een stap wordt 0,8 s na de laatste opgeslagen (ook bij sluiten van de speler); een
  andere ondertitel start op 0.
- Nog niet: opslaan vanuit de app en de tv-app (die gebruiken de bewaarde correctie wel, maar een stap daar wordt niet
  bewaard), en een correctie voor een andere beeldsnelheid (als de verschuiving steeds verder uitloopt).
- Tests: backend (opslaan, afgerond, in de lijst, in het bestand met en zonder offset, `delay=0`, eerder, controles:
  niet ingelogd, te groot, tekst, extra veld, onbekend), website (start op de bewaarde correctie, `delay=0` in het
  adres, stap opgeslagen; faalt op de oude code). Backend 663, frontend 398 tests; typechecks en lint (0 fouten)
  slagen. Op de server van de eigenaar te bevestigen.
- Versie 0.20.8 in alle `package.json`'s, `app/app.json` (versionCode 20008) en beide lockfiles. De app verandert niet.
  Na de release: server en accountservice bijwerken (app.vidalune.com levert de website mee).
- PR #198 aangemaakt 19 nov op verzoek van de eigenaar ("Maak de PR en als alles groen is merge het maar"); automatische
  voettekst met sessielink meteen weggehaald. Gemerged 19 nov (alle checks groen). Release niet gevolgd.

## Versie 0.20.9 (ondertitel gelijk na spoelen, ook als de server traag antwoordt)

- Eigenaar (19 nov): "Als ik vooruit of achteruit spoel dan gaat de ondertiteling niet mee met de tijd"; website, een
  ondertitel van OpenSubtitles, correctie de ene keer naar voren en de andere keer naar achteren (tot -3,5 s); daarna
  "Bouw het". Nagemeten met echte FFmpeg: een omgepakte stream begint na spoelen op het keyframe vóór het doel, en
  `seekLanding` vindt dat tot op 0,08 s. Maar de website wachtte hooguit 4 s op dat antwoord (`LOCATE_TIMEOUT_MS`) en
  nam daarna aan dat de stream op het doel begon; op de Athlon met de NAS duurt het vaak langer, dus liep de ondertitel
  per sprong 0 tot een paar seconden verkeerd (de lengte tot het vorige keyframe). Niet op de server van de eigenaar
  gemeten.
- Nu: `locateStart` start de stream nog steeds na 4 s op het doel, maar wacht op de achtergrond (tot 60 s) op het echte
  begin (`late`). Komt dat, dan worden klok, balk, opgeslagen positie en ondertitel goedgezet (`beginStream` in
  `Player.tsx`; de ondertitel blijft geschoven voor de gok, `cues`, en het verschil gaat via de vertraging van de
  overlay, dus geen nieuw ondertitelbestand en geen nieuwe stream). De server bewaart gevonden beginpunten (per
  bestand, grootte/tijd en doel, hooguit 500; `seekLanding` in `remux.ts`), zodat dezelfde vraag meteen antwoordt.
- Tests: website (antwoord te laat → ondertitel daarna gelijk, zelfde ondertitelbestand en stream; faalt op de oude
  code; `locateStart` met laat antwoord), backend (beginpunt uit het geheugen, opnieuw na een ander bestand). Backend
  664, frontend 400, cloud 230, app 280 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen.
- Versie 0.20.9 in alle `package.json`'s, `app/app.json` (versionCode 20009) en beide lockfiles. De app verandert niet.
  Na de release: server en accountservice bijwerken (app.vidalune.com levert de website mee).
- PR #199 aangemaakt en gemerged 19 nov op verzoek van de eigenaar ("merge het"; alle checks groen). Release niet gevolgd.

## Versie 0.20.10 (speler gelijk aan de website op telefoon en tv)

- Eigenaar (20 nov): online ondertitels zoeken leek te ontbreken (op de telefoon over het hoofd gezien, op de tv echt
  niet), daarna de wens hierboven ("alles gelijk"). Vergelijking website ↔ app/tv gemaakt en in drie versies
  verdeeld (eigenaar: "Ja begin in deze volgorde"):
  - **0.20.10 speler** (deze versie);
  - **0.20.11 Account en pagina's** op telefoon en tv: talen voor audio en ondertitels, automatisch overslaan,
    volgende aflevering vanzelf en aftellen, spoelstap, surround, kijkgeschiedenis (de app gebruikt die
    instellingen al, maar kan ze niet wijzigen); Collecties; "Mijn aanvragen" voor gewone kijkers; "Alles bekijken"
    bij Trending en Binnenkort;
  - **0.20.12 Beheer op de telefoon**: wat nu alleen op de website staat (bibliotheken toevoegen/wijzigen, Metadata,
    Bibliotheekgezondheid, Intro's en aftiteling, Opschonen, Back-up, Logboek, Auditlogboek, instellingen voor
    afspelen, koppelingen, onderhoud en server). Advies (gemeld): op de tv geen Beheer (formulieren en mappen kiezen
    met een afstandsbediening werken slecht).
- Gebouwd (alleen de app):
  - **Online ondertitels op de tv**: tab "Online" direct na Stijl (alleen als de server gekoppeld is, niet tijdens
    casten). Eerste regel de taal (OK: volgende taal; eerst de eigen talen, dan Engels, dan de rest:
    `languageCycle`), daaronder de resultaten (hooguit 12, "Gemaakt voor dit bestand" erbij) of hoe het zoeken gaat;
    OK haalt de ondertitel op en zet hem aan. Zoekt pas als de tab geopend is. Zelfde zoekfunctie als de telefoon
    (`useOnlineSubtitles` in `OnlineSubtitles.tsx`; `onlineLines` in `lib/onlineSubtitles.ts`).
  - **Ondertitel eerder/later op de tv**: onder in Stijl "Ondertitel eerder (−0,5 s) · nu …", "later" en "terug naar
    gelijk" (`SYNC_LINES`, `syncPick`); het menu blijft open.
  - **Correctie van een opgehaalde ondertitel bewaard** (telefoon en tv, zoals de website sinds 0.20.8): de app haalt
    het bestand met `delay=0` op, begint op de bewaarde correctie (`savedDelay`) en slaat een stap 0,8 s na de
    laatste op (`delayPath`, `PUT /api/online-subtitles/:id/delay`; ook bij sluiten).
  - **Afspeelsnelheid** 0,5× tot 2× (zoals de website): telefoon in het menu, tv als regel in Audio (OK: volgende
    snelheid; `lib/speed.ts`); de meldingsregel staat nu ná de snelheid (`speedLine`, `reportLine`). Niet tijdens
    casten.
  - **Verder kijken of opnieuw beginnen** (zoals de website): opent een titel zonder te zeggen waar, en is er een
    hervatpunt, dan eerst die vraag (`startChoice` in `lib/resume.ts`; tv: ←/→ en OK, Terug sluit). Verder kijken
    (rij en kaart), de knop "Verder vanaf…" op de filmpagina, "Doorgaan met" en een begonnen aflevering in de lijst
    hervatten zonder vraag (`resumeHref`, `?resume=1`); casten naar de tv (Cast Connect) en wat de tv zelf start ook.
- Tests: `speed.test.ts`, `resume.test.ts`, `tvRemote.test.ts` (tab Online, menu blijft open op de taalregel,
  vraag bij het starten), `onlineSubtitles.test.ts`, `subtitleStyle.test.ts`, `segmentReport.test.ts`,
  `playback.test.ts`. App 297, backend 664, frontend 400, cloud 230 tests; typechecks, lint (0 fouten, 4 bekende
  waarschuwingen) en de Android-bundel (Hermes-export) slagen. De schermen zelf hebben geen testomgeving: op telefoon
  en tv te bekijken.
- Verbeterpunten gemeld en op verzoek meegenomen (eigenaar 20 nov: "Neem punt 1 en 2 mee en maak de PR"):
  1. **Telefoon zoekt pas na een tik**: het menu zocht bij elk openen al bij OpenSubtitles (quotum); nu eerst de knop
     "Ondertitels zoeken" (`OnlineSubtitles.tsx`).
  2. **Correctie ook voor ondertitels die bij het bestand horen** (naast het bestand of erin), zoals bij opgehaalde:
     server `subtitle_delays` (migratie `0033_subtitle_delays`, per bestand en `ext-<id>`/`emb-<index>`),
     `PUT /api/media/:id/subtitles/:key/delay` (Zod strikt, ingelogd, toegang tot de bibliotheek, alleen ondertitels
     van dat bestand; 0 wist hem). De lijst geeft elke ondertitel `delay` en `delayUrl` (ook opgehaalde); de
     VTT-bestanden passen de bewaarde correctie toe tenzij de speler `delay=0` vraagt (website en app doen dat en
     schuiven zelf; casten krijgt hem erin, `no-cache`). Website (`subtitleDelayUrl`) en app (`delayPath`,
     `savedDelay`) gebruiken dat voor alle soorten; een stap voor een andere ondertitel wordt eerst opgeslagen in
     plaats van weggegooid.
  Niet meegenomen (punt 3): de timing een eigen tab op de tv geven; wacht op hoe Stijl op de tv bevalt.
- Tests: backend `subtitle-delay.test.ts` (opslaan, in de lijst, toegepast met en zonder offset, `delay=0`, terug naar
  0, controles, geen toegang), website (ondertitel bij het bestand start op de bewaarde correctie en slaat op waar de
  server zegt; faalt op de oude code; `subtitleDelayUrl`), app (`playback.test.ts`). Backend 667, frontend 403, cloud
  230, app 297 tests; typechecks, lint (0 fouten, 4 bekende waarschuwingen) en de Android-bundel slagen.
- Versie 0.20.10 in alle `package.json`'s, `app/app.json` (versionCode 20010) en beide lockfiles. De app verandert,
  dus de release bouwt de APK en het `.aab`. Na de release: server, accountservice (website) en app bijwerken.
- PR #200 aangemaakt 20 nov op verzoek van de eigenaar ("maak de PR"); geen sessielink in de tekst. Gemerged 20 nov
  op verzoek van de eigenaar ("Merge het als alles groen is"; alle checks groen). Release niet gevolgd.
- Eigenaar (20 nov): "De website loopt gelijk nu" (ondertitel na spoelen gelijk op de website; 0.20.9/0.20.10).
  Telefoon en tv nog niet gemeld.

## Versie 0.20.11 (Account en pagina's op telefoon en tv)

- **Play Console: "android.hardware.wifi is vereist"** (eigenaar 20 nov, bij de upload van 0.20.10; "Toch doorgaan" kan).
  `expo-network` (sinds 0.19.65) vraagt `ACCESS_WIFI_STATE`, waaruit Android afleidt dat wifi verplicht is; een tv-box
  met alleen een kabel kon de app dan niet installeren. Eigenaar: "Ja neem het mee in 0.20.11". Gedaan (lokaal, nog geen
  versienummer): `withTv` zet `android.hardware.wifi` op niet verplicht, net als het touchscreen; `tvApp.test.ts`
  bijgewerkt; `expo prebuild` geeft de regel in het manifest. App 297 tests en typecheck slagen.
- Eigenaar (20 nov): "Bouw 0.20.11 maar". Gebouwd (alleen de app; server en website ongewijzigd):
  - **Account → instellingen** (telefoon en tv; `PlaybackSettings`/`ChoiceRow` in `components/Settings.tsx`, logica in
    `lib/settings.ts`): elke rij toont de keuze en klapt de opties eronder open (aanraken of pijltjes en OK). Bij het
    account (zoals de website): audiotaal, ondertiteling tonen, ondertiteltaal en reservetaal (alleen aan te passen
    waar ze iets doen, `subtitleFields`), terugblikken/intro's/aftiteling overslaan, Stemmen. Op dit toestel (zoals in
    een browser): volgende aflevering automatisch, aftelling (5-30 s), spoelstap, Geluid stereo/surround 5.1
    (`storedDevicePrefs` in `remember.ts`). Een audiotaal gekozen in Account wint van het spoor dat laatst in de speler
    gekozen is (`forgetAudio`), zoals op de website.
  - **Speler**: aftelling uit de instelling; automatisch uit = geen kaart en geen automatische sprong vanaf de
    aftiteling (zoals de website); surround stuurt `audioChannels: 'surround'` mee (de server kende dat al).
  - **Jouw lijsten** op Account: Kijklijst, Favorieten, **Collecties** (`collections/index.tsx`: slimme collecties en
    die van de bibliotheek; een slimme opent `browse.tsx` met zijn filters; `collections/[id].tsx`), **Mijn aanvragen**
    (`requests.tsx`, met status en voortgang van ophalen; alleen met Seerr) en **Kijkgeschiedenis**
    (`account/history.tsx`, 30 per pagina, tik opent de film of serie).
  - **Alles bekijken** bij elke catalogusrij op Home (telefoon; `discover/[row].tsx`, `discoverHref`/`discoverRowFor`).
    Op de tv niet: de rijen laden daar verder als je naar rechts gaat, en een extra stop per rij maakt omlaag gaan
    trager.
  - Niet in deze versie: collecties maken of bewerken (alleen beheerder; hoort bij 0.20.12), de ondertitelstijl op
    Account (staat al in het menu van de speler).
  - Tests: `settings.test.ts`, `collections.test.ts` (ook `historyTarget`), `discover.test.ts` ("Alles bekijken");
    app 307 tests, typecheck, lint (0 fouten, 4 bekende waarschuwingen) en de Android-bundel (Hermes-export) slagen.
    De schermen zelf op telefoon en tv te bekijken.
- Versie 0.20.11 in alle `package.json`'s, `app/app.json` (versionCode 20011) en beide lockfiles. De app verandert,
  dus de release bouwt de APK en het `.aab`. README bijgewerkt.
- **Trailer in een venster in de app** (eigenaar 22 nov: "Bouw het maar"; zie "Gemeld tijdens het testen"). Telefoon,
  tablet en tv: `TrailerButton` opent een venster over de pagina met `react-native-webview` 13.16.1 (nieuw, via
  `npx expo install`; geen extra rechten in het manifest). Daarin YouTube's ingesloten speler van
  `youtube-nocookie.com`, zoals op de website, die meteen speelt (`trailerHtml` in `lib/trailer.ts`; herkomst
  `https://app.vidalune.com` via `baseUrl` en `origin`, anders weigert YouTube; `incognito`, dus geen cookies). Einde
  van de trailer sluit het venster; mag YouTube hem niet insluiten (fout 150/153 of het script laadt niet), dan gaat het
  venster dicht en opent de YouTube-app zoals voorheen (`trailerEvent`). Een link in de speler opent buiten de app.
  Telefoon: ✕ rechtsboven en Terug; tv: alleen Terug (geen knop die de focus pakt). Tests: `trailer.test.ts` (pagina,
  vreemde id, berichten); app 309 tests, typecheck, lint en de Android-bundel slagen. Op de Chromecast te bevestigen:
  speelt hij met geluid, sluit Terug het venster, en blijft de app staan.
- PR #201 aangemaakt 22 nov op verzoek van de eigenaar ("Maak een PR maar"); geen sessielink in de tekst. De eigenaar
  merget zelf (geen toestemming om te mergen gegeven). Gemerged 24 nov op verzoek van de eigenaar ("Push de PR maar, en
  ga verder met wat jij denkt wat goed is"; alle checks groen). Release niet gevolgd; de app verandert, dus de release
  bouwt de APK en het `.aab`.
- **Metadata ophalen in de app** (eigenaar 24 nov: "Doe maar in 0.20.11 bouw het maar"; zie "Gemeld tijdens het testen").
  `AdminTitleMenu` (`components/AdminTitleMenu.tsx`, logica in `lib/adminItem.ts`): ronde ⋯-knop naast Kijklijst,
  Favoriet en Gezien op film- en seriepagina, alleen voor beheerders, op telefoon, tablet en tv. Menu: Toevoegen aan
  collectie (vinkjes bij de collecties van de beheerder; maken blijft op de website), Koppeling herstellen (titel en
  jaar, zoeken via `/api/admin/match/search`, kiezen met poster en zekerheid; een film die samengevoegd wordt opent de
  nieuwe pagina) en Metadata vernieuwen (`/api/admin/refresh`, melding na afloop). Server ongewijzigd; `MovieDetail` en
  `ShowDetail` in de app kregen `match` en `collections` (gaf de server al). README bijgewerkt. Tests:
  `adminItem.test.ts`; app 315 tests, typecheck, lint (0 fouten, 4 bekende waarschuwingen) en de Android-bundel slagen.
  Op telefoon en tv te bekijken.

## Versie 0.20.12 (Beheer op de telefoon; in aanbouw)

- Eigenaar (24 nov): "ga verder met wat jij denkt wat goed is"; gekozen: 0.20.12, de afgesproken volgende stap. Gebouwd in
  delen; nog geen versienummer en geen PR (eerst moet release `v0.20.11` compleet zijn).
- **Deel 1** (alleen de app, server ongewijzigd; telefoon en tablet, Beheer-tab):
  - **Metadata** (`app/admin/metadata.tsx`): films en series die niet zeker herkend zijn (`/api/admin/review`), minst
    zeker eerst, met bestandsnaam en zekerheid; Koppeling herstellen (`FixMatch` uit `AdminTitleMenu`, nu met
    `follow={false}`) en Metadata vernieuwen. Taal en volwassen titels blijven op de website.
  - **Intro's en aftiteling** (`app/admin/segments/index.tsx`, `[id].tsx`): status (bezig, wacht, aantallen, fouten,
    onzeker, met de hand, meldingen), alles opnieuw analyseren (met vraag), afleveringen die niet lukten, series (eerst
    die met problemen); per serie de meldingen van kijkers (Afgehandeld), per seizoen en aflevering wat gevonden is (tijd,
    zekerheid, bron), opnieuw analyseren en een correctie weghalen. Tijden met de hand aanpassen nog alleen op de website.
  - **Logboek** (`app/admin/logs.tsx`): laatste regels, nieuwste boven, filter op niveau en tekst, elke 5 s vernieuwd,
    tik toont de stack. **Auditlogboek** (`app/admin/audit.tsx`): groepen zoals de website, 50 per keer, "Meer laten
    zien"; teksten van de website overgenomen (`auditLabel`, 57 acties).
  - Logica in `lib/adminPages.ts` (getest: `adminPages.test.ts`), filterknoppen `Chips` in `components/Admin.tsx`.
    App 324 tests, typecheck, lint (0 fouten, 4 bekende waarschuwingen) en de Android-bundel slagen.
- Eigenaar (24 nov): "ik ga eerst dit bekijken voordat we verder gaan"; deel 2 pas na zijn reactie.
- Eigenaar (24 nov): "Maak wel alvast een PR zodat we het al klaar hebben staan". Versie 0.20.12 in alle `package.json`'s,
  `app/app.json` (versionCode 20012) en beide lockfiles; PR als concept (draft), zodat hij niet gemerged wordt voordat
  release `v0.20.11` compleet is en de eigenaar deel 1 bekeken heeft. Geen sessielink in de tekst.
- **Laadmelding bij elke wissel van stream** (eigenaar 25 nov: "Dat laden moet gewoon algemeen wezen"; "Ja bouw het
  maar in 0.20.12"). Eén gedeelde toestand `nextSwitch`/`switchLabel` (`lib/streamSwitch.ts`, zelfde bestand in `app/` en
  `frontend/`, getest): start (reden) → nieuwe stream laadt → speelt = weg; mislukt = weg. Bij Stemmen, een ander
  audiospoor en spoelen dat een nieuwe stream start pauzeert de speler meteen en toont een laadcirkel met "Stemmen
  aanpassen…", "Audiospoor wisselen…" of "Laden vanaf hier…" tot de nieuwe stream speelt (website, telefoon en tv).
  Website: een keuze die niets verandert doet niets meer; geeft de server dezelfde stream terug, dan speelt hij verder.
  App: lukt opslaan van Stemmen niet, dan speelt hij door met een melding. Niet tijdens casten. Tests: website 409
  (twee nieuwe in `Player.test.tsx`: melding tot de nieuwe stream speelt; zelfde stream speelt door), app 328;
  typechecks, lint (0 fouten, 4 bekende waarschuwingen), website-build en Android-bundel slagen. Op een echt toestel te
  bevestigen.
- PR #202 gemerged 25 nov op verzoek van de eigenaar ("Merge de PR maar"; alle checks groen, release `v0.20.11`
  compleet: APK, `.aab`, beide `.deb`'s en `setup.exe`). Release `v0.20.12` niet gevolgd. Deel 2 gaat in een volgende
  versie.

## Versie 0.20.13 (Beheer op de telefoon, deel 2)

- Eigenaar (25 nov): "Begin maar met deel 2", "Je mag meerdere agents gebruiken". Gebouwd met vijf agents (alleen de
  app; server en website ongewijzigd), telefoon en tablet, Beheer-tab:
  - **Bibliotheken** (`admin/libraries.tsx`, `admin/library.tsx`): toevoegen en wijzigen (type, naam, map met mapkiezer
    via `/api/libraries/folders`), verwijderen (bestanden blijven), scannen, metadata vernieuwen, opnieuw analyseren,
    lege bibliotheek "Titels verwijderen", scaninstellingen (schema, map bewaken, scannen bij start, uitstellen tijdens
    kijken). **Bibliotheekgezondheid** (`admin/health.tsx`). Logica `lib/adminLibraries.ts`.
  - **Collecties** (`admin/collections.tsx`, `admin/collection.tsx`): met de hand (titels toevoegen via zoeken,
    weghalen) en slim (filters zoals Bladeren), naam wijzigen, verwijderen. Filters van een bewaarde slimme collectie
    wijzigen kan niet (ook niet op de website; server kent alleen naam/omschrijving). Logica `lib/adminCollections.ts`.
  - **Opschonen** (`admin/cleanup.tsx`: verwijderen aan/uit, regels, eigen regels, bewaarde en geplande bestanden, lijst
    met selectie en verwijderen met bevestiging) en **Back-up** (`admin/backup.tsx`: schema, nu maken, controleren,
    terugzetten met dubbele vraag, verwijderen). Downloaden van een back-up alleen op de website (nieuwe pakketten
    nodig). Logica `lib/adminCleanup.ts`.
  - **Instellingen**: Afspelen, Koppelingen (Seerr, Sonarr, Radarr), Onderhoud, Server en Vidalune-account (koppelen
    met code, relay, direct adres); elk paneel slaat alleen zijn eigen velden op. Ontkoppelen en relay uit vragen in de
    app een extra bevestiging (de app opent de server via het account). `components/AdminSettings.tsx`,
    `lib/adminSettings.ts`.
  - **Tijden van intro's met de hand** (`SegmentEditor.tsx` in `admin/segments/[id].tsx`): per aflevering begin/einde per
    deel (m:ss of seconden), controles zoals de server. Logica `lib/segmentEdit.ts`.
- Tests: `adminLibraries`, `adminCollections`, `adminCleanup`, `adminSettings`, `segmentEdit`; app 404 tests, typecheck,
  lint (0 fouten, 4 bekende waarschuwingen) en de Android-bundel slagen. De schermen zelf op de telefoon te bekijken.
- Versie 0.20.13 in alle `package.json`'s, `app/app.json` (versionCode 20013) en beide lockfiles. README bijgewerkt.
- **Na internetuitval weer verder** (eigenaar 26 nov: na internetuitval tijdens het kijken op de tv moest hij de
  container herstarten; "bouw het maar"; meegenomen in 0.20.13, PR #203 was nog niet gemerged):
  - Server: de relaytunnel (`relay-client.ts`) pingt zelf elke 20 s en breekt de tunnel af na 70 s zonder teken van de
    relay (bericht, ping of pong), waarna hij opnieuw verbindt. Een stil weggevallen verbinding gaf nooit `close`, dus
    bleef de server op een dode tunnel zitten. Ook: opnieuw starten met andere gegevens opende twee tunnels (de oude
    `close` plande nog een poging); nu één.
  - App (telefoon en tv): na de drie snelle pogingen op dezelfde plek wacht de speler op de verbinding ("Verbinding
    kwijt. Wachten op de server…"), elke 5 s een poging, 10 minuten lang; dan pas de foutmelding (`retryAt`). Ook een
    stream die opnieuw geopend wordt terwijl het net nog weg is, telt mee.
  - Tests: `backend/test/relay-client.test.ts` (stille tunnel, levende tunnel blijft, één tunnel na nieuwe gegevens;
    twee falen op de oude code), `retryAt` in `playback.test.ts`. Backend 670, app 405 tests; typechecks en lint (0
    fouten, 4 bekende waarschuwingen) slagen. Op de tv te bevestigen: router even uit tijdens het kijken.
- PR #203 aangemaakt 25 nov op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. Release
  `v0.20.12` liep toen nog (Debian klaar bezig, daarna app en Windows): niet mergen voordat die compleet is.
  26 nov: alle checks groen en release `v0.20.12` compleet (APK, `.aab`, beide `.deb`'s en `setup.exe`); mag gemerged
  worden als de eigenaar het zegt.
  Gemerged 26 nov op verzoek van de eigenaar ("Merge het maar als alles groen is"; alle checks groen). Release niet
  gevolgd; de app en de server veranderen, dus de release bouwt de APK en het `.aab`. Na de release: server en app
  bijwerken.

## Versie 0.20.14 (tv: terug naar Home na een half uur niet kijken)

- Eigenaar (26 nov): "Doe maar een half uur, bouw het maar" (zie "Gemeld tijdens het testen"). Alleen de tv; telefoon
  ongewijzigd, server en website ongewijzigd.
- `lib/idleReset.ts` (getest): `idleTracker` telt een half uur (`IDLE_RESET_MS`) vanaf de laatste toets of vanaf het
  moment dat het afspelen stopte; tijdens afspelen nooit. `TvIdleReset` (in de root-layout, alleen op de tv) kijkt elke
  minuut en bij terugkomen van de app (`AppState`, ook na tv uit of screensaver): tijd om, dan alle schermen dicht,
  naar Home, alle lijsten opnieuw ophalen en Home begint opnieuw bovenaan (`homeReset`, `key` op `TvHome`). Inloggen en
  serverkeuze (`/`, `/cloud`) blijven ongemoeid (`resettable`). Een gepauzeerde speler gaat ook dicht; die bewaart bij
  sluiten zijn plek, dus Verder kijken gaat verder. Toetsen tellen via de focus (`useTvFocus`) en in de speler via
  `RemoteKeys`. De app wordt niet afgesloten of herstart.
- Tests: `idleReset.test.ts`; app 411 tests, typecheck en de Android-bundel (Hermes-export) slagen; `expo lint` start
  hier niet (geen configuratie gevonden, zoals eerder). Op de tv te bevestigen: een half uur niets doen, of de tv uit en
  na een half uur weer aan.
- Versie 0.20.14 in alle `package.json`'s, `app/app.json` (versionCode 20014) en beide lockfiles. De app verandert, dus
  de release bouwt de APK en het `.aab`. README bijgewerkt.
- Release `v0.20.13` compleet (26 nov: APK, `.aab`, beide `.deb`'s en `setup.exe`). PR #204 aangemaakt op verzoek van de
  eigenaar ("Maak de PR maar"); geen sessielink in de tekst.
  Gemerged 26 nov op verzoek van de eigenaar ("Merge het maar als alles groen is"; alle checks groen). Release niet
  gevolgd; de app verandert, dus de release bouwt de APK en het `.aab`.

## Versie 0.20.15 (direct adres na een Cloudflare-storing, hervatpunt van een ander apparaat)

- Eigenaar (26 nov): "bouw het maar", na de geweigerde Cloudflare-sleutel en het hervatpunt (zie "Gemeld tijdens het
  testen"). Zijn vraag of de update de sleutel brak: nee, `cloud/` veranderde sinds 0.20.12 alleen in versienummer, en
  Cloudflare zei "Unable to authenticate" (sleutel kwam aan, werd geweigerd).
- **Heartbeat meteen beantwoord** (`cloud/src/app.ts`): naam, versie en adres worden meteen bewaard; DNS bijwerken en
  de poorttest lopen apart (`checkDirect`, één tegelijk per server) en het antwoord wacht er hooguit 4 s op
  (`HEARTBEAT_WAIT_MS`). Een trage of weigerende Cloudflare liet de server eerder na 10 s "not reachable" melden.
- **Bestaand record blijft gelden**: mislukt bijwerken terwijl het publieke adres niet veranderde, dan blijft het
  directe adres bruikbaar (`recordHolds`). Vandaag stond het record gewoon goed, maar gooide Vidalune het adres weg,
  waardoor de tv thuis niets kon afspelen.
- **Reden**: `CloudflareError`/`dnsProblem` (`cloudflare-dns.ts`: `token` bij een geweigerde sleutel, anders
  `cloudflare`); `directAccess.problem` (`token`, `cloudflare`, `no-public-ip`, `port`) naar de server. De server houdt
  bij sinds wanneer vidalune.com niet bereikbaar is (`unreachableSince`). Beheer > Vidalune-account toont dat in plaats
  van alleen "Waiting". Control Center: "Aandacht nodig" bij een geweigerde sleutel (`dnsHealth`).
- **App**: alle directe adressen tegelijk proberen (`firstInOrder` in `reconnect.ts`, ook voor `findReachable`; een
  Docker-adres dat niet antwoordt kost geen 4 s meer per start); antwoordt geen enkel adres, dan blijft hij 10 minuten
  elke 5 s zoeken ("Verbinding kwijt. Wachten op de server…", `NoEndpointError`) en daarna een Nederlandse melding.
- **Hervatpunt** (app en website, `lib/resumeGuard.ts`): bij sluiten of pauzeren alleen opslaan als de plek sinds de
  laatste opslag veranderd is; na een pauze van 2 minuten of langer eerst de plek van de server vragen en daarheen gaan
  als er elders verder gekeken is (niets opslaan zolang dat loopt).
- Niet gebouwd: **thuis via het eigen netwerk**. De thuisadressen die de server nu meldt zijn kale IP-adressen over
  https; het certificaat is voor `<id>.media.vidalune.com`, dus Android weigert ze (ook op een gewone installatie), en
  in Docker is het adres dat van de container. Werkend maken vraagt een tweede naam met het thuisadres (DNS-record
  naar een privé-adres, certificaat voor beide namen, thuisadres instellen in Beheer); sommige routers blokkeren zo'n
  antwoord (DNS-rebinding-bescherming). Voorgelegd aan de eigenaar als aparte versie.
- Tests: cloud (snel antwoord bij trage Cloudflare, sleutel geweigerd, record blijft, geen publiek adres, reden per
  foutcode, Control Center), backend (`unreachableSince`), website (redenen op de pagina, gepauzeerde speler slaat niet
  opnieuw op, na lange pauze naar de plek van elders), app (`firstInOrder` via `streamFrom`, `NoEndpointError`,
  `resumeGuard`). Backend 671, frontend 416, cloud 236, app 415 tests; typechecks en lint (0 fouten, 4 bekende
  waarschuwingen) slagen.
- **Lange ondertitelnaam in de tv-speler** (eigenaar 27 nov, zie "Gemeld tijdens het testen"): naast de tijd alleen de
  taal (`captionLabel` in `lib/playback.ts`: taalnaam, anders code, anders het label; "· Forced"); het label krimpt
  met "…" (`flexShrink`, hooguit 280 breed), de tijd niet, dus de knoppen blijven in beeld. Webspeler op de Chromecast
  ook: `ccLabel` noemt de taal als het spoor er een heeft (`Intl.DisplayNames`), en `.cc` hooguit 40 % breed met "…".
  Tests: `captionLabel` (app), `ccLabel` met een releasenaam (cloud). App 416, cloud 236 tests slagen. Op de tv te
  bevestigen.
- Versie 0.20.15 in alle `package.json`'s, `app/app.json` (versionCode 20015) en beide lockfiles. App, server,
  website en accountservice veranderen. Na de release: accountservice, server en app bijwerken.
- **Twee laadcirkels bij een wissel** (eigenaar 27 nov: "Als je de audio verandert dan komen er 2 circles in beeld";
  "Bouw het maar"). In de app (telefoon en tv) stonden de cirkel van de melding ("Audiospoor wisselen…", ook bij Stemmen,
  spoelen met een nieuwe stream en "Verbinding kwijt…") en de gewone laadcirkel van de speler tegelijk in beeld. Nu
  verschijnt de gewone alleen als er geen melding staat (`showsPlainSpinner` in `lib/streamSwitch.ts`, getest). De
  website toonde al één cirkel met de tekst eronder. Op telefoon en tv te bevestigen.
- **Gezien bij 95 % of bij de aftiteling; aftiteling van films** (eigenaar 28 nov: "95% is beter denk ik", daarna "Ja
  laten we films ook scannen zodat we altijd de juiste timing hebben voor films"). Een titel telt als gezien bij 95 % (was
  90 %, `COMPLETION_THRESHOLD`), of eerder vanaf het begin van de aftiteling als die zeker (hoog/gemiddeld) gevonden of met
  de hand gezet is, en na de helft van de titel ligt (`creditsStartOf` in `routes/user-data.ts`). Geldt voor website, app,
  tv en casten (de server beslist). Films: nieuwe tabel `movie_segments` (migratie `0034_movie_segments`); de
  achtergrondtaak (`SegmentDetector`) pakt na de seizoenen elke film één keer (opnieuw bij een ander bestand of
  `MOVIE_DETECTION_VERSION`): eerst hoofdstukken, anders (met beeldanalyse aan) het beeld van de laatste 20 minuten (hooguit
  een kwart), zelfde herkenning als bij afleveringen (`movie-credits.ts`); aftiteling vóór 70 % telt niet. Films korter dan
  20 minuten niet. Beheer > Intro's en aftiteling (website en app) toont hoeveel films geanalyseerd zijn en met aftiteling,
  en welke film bezig is. Nog niet: "Aftiteling overslaan"/knop bij films in de speler en tijden met de hand voor films.
  Tests: backend `movie-credits.test.ts` (beeld, hoofdstukken, één keer, gezien bij aftiteling/95 %, aflevering met zekere
  en zwakke aftiteling) en `user-data.test.ts` (92 % niet meer gezien; faalt op de oude code), website `Segments.test.tsx`,
  app `adminPages.test.ts`. Backend 677, frontend 418, app 418 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen. Op de server van de eigenaar te bevestigen.
- PR #205 aangemaakt 27 nov op verzoek van de eigenaar ("Maak de pr aan"); geen sessielink in de tekst. Release
  `v0.20.14` was compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`). De eigenaar merget zelf.
  Gemerged 28 nov door de eigenaar. Release niet gevolgd (afspraak 12 nov). Na de release bijwerken: accountservice
  (`vidalune-cloud`), server en app. De server scant daarna alle films één keer op hun aftiteling.

## Versie 0.20.16 (pagina per persoon uit de cast)

- Eigenaar (2 dec): "Bouw het maar" (zie "Gemeld tijdens het testen"). Website, telefoon en tv.
- Server: `GET /api/people/:tmdbId` (ingelogd, Zod), `PeopleLookup` (`services/people.ts`): TMDB `/person/{id}` met
  `external_ids,combined_credits` in de metadatataal (Engelse biografie als er geen is in die taal), een dag bewaard
  (hooguit 500 personen). Geeft naam, foto, biografie, geboren/overleden, leeftijd (`ageOf`), geboorteplaats, "bekend
  van", social media als links (`socialsOf`: alleen nette namen, nooit een ander adres), `library` (titels op de server
  waar de kijker bij kan, via TMDB-id en via de eigen cast) en `other` (de rest, elke titel één keer met de rollen
  samen, zonder talkshows en nieuws, hooguit 60, nieuwste eerst). TMDB niet bereikbaar: wat de server weet
  (`complete: false`). De cast bij film en serie geeft nu ook `tmdbId`. Accountservice: `/person/{id}` toegestaan
  (alleen die vraag, Zod strikt).
- Website: pagina `/person/:id` (`pages/Person.tsx`): foto, feiten, social media als knoppen (nieuw tabblad), biografie
  met "Meer lezen", rasters "In je bibliotheek" en "Speelde ook in" (met Seerr naar de aanvraagpagina, anders geen
  link). Cast op film-, serie- en aanvraagpagina linkt erheen.
- App: scherm `person/[id]` op telefoon en tv; op de tv geen social media en de biografie in een blok dat de focus
  krijgt. Castkaarten op telefoon en tv openen het (ook op de aanvraagpagina van de tv).
- Tests: backend `people.test.ts` (leeftijd, links, titels; endpoint met bibliotheek eerst, toegang per bibliotheek,
  één keer per dag naar TMDB, TMDB plat, onbekend, niet ingelogd, `tmdbId` in de cast), cloud (`/person` toegestaan,
  andere vragen niet), website `Person.test.tsx`, app `person.test.ts`. Op de tv te bekijken.
- Versie 0.20.16 in alle `package.json`'s, `app/app.json` (versionCode 20016) en beide lockfiles. App, server, website
  en accountservice veranderen. Na de release: accountservice bijwerken (anders geen persoonsgegevens via vidalune.com),
  server en app.
- PR #206 aangemaakt 2 dec op verzoek van de eigenaar ("Maak de pr"); geen sessielink in de tekst. De eigenaar merget
  zelf.

## Versie 0.20.17 (nieuwe Home op de telefoon)

- Eigenaar (2 dec): "Bouw het maar" (zie "Gemeld tijdens het testen"). Alleen de app op telefoon en tablet; tv, server
  en website ongewijzigd.
- Home (`app/(tabs)/home.tsx`, `components/PhoneHome.tsx`, logica `lib/phoneHome.ts`): knoppen Series, Films, Genres en
  Collecties onder het logo (`HomeChips`); grote kaart (`PhoneHeroCard`, `phoneHero`): wat je aan het kijken bent, anders
  de nieuwste titel (`heroPick`, zoals website en tv), staande poster met paarse gloed, Afspelen en Kijklijst (de film,
  of de serie van een aflevering); Verder kijken als staande kaarten met afspeelknop, voortgang, "nog X min" (`timeLeft`)
  en ⓘ naar de pagina (`ContinueTallShelf`). Daarna Recent toegevoegd, Kijklijst, Films, Series, Favorieten en de
  catalogus. Geen zoekknop bovenin (de tab Zoeken is er al) en geen "Populair op deze server".
- Tabbalk op de telefoon: Home, Zoeken, Mijn lijst, Account. Beheer is geen tab meer: beheerders openen het onder
  Account ("Server beheren", eigenaar 2 dec: "onder account komt de admin beheer"), met een pijl terug naar Account. Films, Series en Genres zijn geen tab
  meer (`tabShown`) maar openen via de knoppen op Home, met een pijl terug naar Home. Nieuw tabblad Mijn lijst
  (`app/(tabs)/mylist.tsx`): Kijklijst en Favorieten met knoppen bovenaan. Op Account staan Kijklijst, Favorieten en
  Collecties op de telefoon niet meer (dubbel); op de tv wel.
- Niet gebouwd: labels "Nieuw toegevoegd"/"Nieuwe aflevering" op posters (de server geeft daar geen gegevens voor),
  Genres als uitklapmenu (opent de genrepagina).
- Tests: `phoneHome.test.ts`; app 426 tests, typecheck, lint (0 fouten, 4 bekende waarschuwingen) en de Android-bundel
  slagen. Op de telefoon te bekijken.
- Versie 0.20.17 in alle `package.json`'s, `app/app.json` (versionCode 20017) en beide lockfiles. Eigenaar (2 dec): "Je
  kan het toevoegen aan de PR 206 dan kunnen we meerdere updates tegelijkertijd pushen": PR #206 bevat nu 0.20.16 en
  0.20.17 en wordt als 0.20.17 uitgebracht (een tag `v0.20.16` komt er niet).
- 2 dec: "merge het maar als alles groen is", maar er draaide geen enkele check: GitHub Actions start niets sinds 28 nov
  ("The job was not started because your account is locked due to a billing issue", screenshot eigenaar). Niet gemerged.
  Eigenaar lost de betaling op bij GitHub (Settings > Billing); daarna starten de checks opnieuw (zo nodig met
  "Re-run" op de PR) en mag het gemerged worden als alles groen is. Zonder Actions komt er ook geen release.
  Eigenaar (2 dec): kan de betaling nu niet oplossen; PR #206 blijft open tot Actions weer werkt.
  Gemerged 2 dec door de eigenaar (checks op de laatste code-commit groen). De releaseketen stond daarna in de wachtrij
  van GitHub Actions; release `v0.20.17` niet gevolgd.

## Versie 0.20.18 (kwaliteit kiezen, thuis via het eigen netwerk, aftiteling films, voorbeeldbeelden)

- Eigenaar (2 dec): "Bouw het maar", na de keuze voor deze vier punten ("Voorbeeld beelden moeten er dan ook bij want
  dat staat naar mijn mening al een poosje op de planning"; thuisadres: "Kunnen we het ip niet laten detecteren want
  mensen willen niet daar veel moeite in stoppen?"). Gebouwd met agents, samengevoegd op de branch. Daarna thema's.
- **Aftiteling overslaan bij films** (website, app, tv, Chromecast): `/api/movies/:id` geeft `segments`
  (`moviePlaybackSegments` in `segments/store.ts`: alleen een zekere aftiteling, hoog/gemiddeld); `/api/cast/tv` ook
  voor films. Spelers gebruiken de bestaande knop en "volgende"-logica.
- **Kwaliteit kiezen** (website, telefoon, tv): Automatisch / Origineel / 1080p / 720p / 480p
  (`backend/src/playback/quality.ts`, `lib/quality.ts` in website en app). Automatisch: thuis het origineel, buitenshuis
  hooguit de nieuwe instelling "Maximale kwaliteit buitenshuis" (`remoteQuality`, Beheer > Afspelen). Kleiner dan het
  bestand: de kopie van de optimizer van die maat, anders live omgezet (geschaald, maximale bitrate). Wisselen herstart
  op dezelfde plek met "Kwaliteit wisselen…"; keuze per apparaat. Casten ongewijzigd.
- **Voorbeeldbeelden bij het spoelen** (website, telefoon, tv): de server maakt op de achtergrond elke 10 s een klein
  plaatje (alleen keyframes, één thread, nice 19, 10×10 per blad in `data/thumbnails/`), met de regels van het vooraf
  klaarzetten (onderhoudsvenster, stille server, stopt bij kijken); een titel die gespeeld wordt gaat voor. Instelling
  "Voorbeeldbeelden voor de tijdlijn maken" in Beheer > Onderhoud (website en app). `GET /api/media/:id/thumbnails`
  en de bladen, met bibliotheektoegang (en het afspeel-/cast-token). Website: muis of slepen op de tijdlijn; telefoon:
  slepen; tv: ←/→.
- **Thuis via het eigen netwerk**: de server vindt zijn thuisadres zelf (`services/home-address.ts`): `.deb`, Windows of
  Docker met host-netwerk uit de eigen netwerkkaarten (Docker-, VM- en VPN-kaarten overgeslagen); Docker-bridge uit de
  Host-kop van een verzoek vanaf een privé-adres (thuis één keer `http://<ip>:<poort>` openen). Handmatig adres in
  Beheer > Vidalune-account alleen als uitwijk (`PUT /api/admin/cloud/home-address`, Zod, auditlog). De heartbeat meldt
  het; de accountservice zet `<id>-home.media.vidalune.com` (A-record naar het privé-adres, migratie
  `0020_home_address`, opgeruimd met de wees-records) en geeft één certificaat voor beide namen. Spelers zetten thuis de
  thuisnaam voorop (`atHome` in `/playback`) en vallen terug op het publieke adres. Chromecast gebruikt hem nog niet.
- Tests: backend 722, frontend 437, cloud 242, app 438; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen.
- Versie 0.20.18 in alle `package.json`'s, `app/app.json` (versionCode 20018) en beide lockfiles. App, server, website
  en accountservice veranderen. Na de release: eerst de accountservice bijwerken (migratie, thuisrecord, certificaat met
  twee namen), dan server en app.
- Op echte hardware te testen: kwaliteit omlaag met omzetten op de Athlon (en VAAPI/NVENC met schalen); voorbeeldbeelden
  maken op de NAS (hoe lang per film); tv en telefoon thuis met internet uit (speelt via de thuisnaam); een router met
  DNS-rebinding-bescherming (moet stil terugvallen op het publieke adres); Chrome kan thuis op app.vidalune.com om
  toestemming voor het lokale netwerk vragen; thuis met IPv6 kan `atHome` onterecht uit zijn; in Docker moet de
  hostpoort gelijk zijn aan de poort van de listener.
- Losse eindjes: geen test van begin tot eind voor voorbeeldbeelden met het cast-token; nagaan dat het vooraf
  klaarzetten en de voorbeeldbeelden nooit tegelijk een bestand lezen.
- Release `v0.20.17` compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`). PR #207 aangemaakt 3 dec op verzoek van de
  eigenaar ("Maak de pr"); geen sessielink in de tekst. De eigenaar merget zelf.
  Gemerged 3 dec op verzoek van de eigenaar ("Merge het maar"; alle checks groen). Release niet gevolgd. Na de
  release: eerst de accountservice bijwerken, dan server en app.

## Versie 0.20.19 (aftiteling in de app en op de tv: klein beeld en de volgende aflevering)

- Eigenaar (3 dec): "Bouw het maar" (zie "Gemeld tijdens het testen"). Alleen de app, telefoon en tv; server en website
  ongewijzigd (de server gaf `stillPath`, `overview`, `runtime` en `durationSec` van de volgende aflevering al mee).
- Zodra de kaart "Volgende aflevering" verschijnt (begin van de aftiteling, of de laatste seconden), krimpt het beeld met
  een vloeiende beweging (600 ms, `LayoutAnimation`) naar linksboven en speelt daar door (`shrunkFrame` in
  `lib/upNext.ts`: tv 38 %, telefoon 44 % van het scherm). Erachter de still van de volgende aflevering (of de achtergrond
  van de serie), vervaagd en donker (`UpNextBackdrop`). Rechtsonder `UpNextPanel` (`components/UpNextPanel.tsx`): still met
  afspeelteken, "Volgende aflevering · S01E05 · 48m", titel en beschrijving, de knop die vol loopt tijdens het aftellen
  (`countdownFill`) en "Aftiteling kijken". Telefoon: tikken op het kleine beeld of de knop zet het beeld weer groot; liggend
  zonder still op de kaart (laag scherm). Tv: ←/→ tussen de knoppen, OK, Terug = aftiteling kijken; ↑/↓ doen niets (de balk
  past niet bij een klein beeld, net als op de website). Ondertitels en bediening weg zolang het beeld klein is. Niet tijdens
  casten. De oude losse kaart (telefoon en `TvPlayer`) is vervangen.
- Tests: `upNext.test.ts`, `tvRemote.test.ts` (↑/↓ bij de kaart); app 445 tests, typecheck en de Android-bundel slagen.
- Daarna (eigenaar 3 dec: "Bouw 1 tot en met 3 maar"), zoals de website:
  1. **Kaart ook zonder automatisch afspelen**: bij de aftiteling (of de laatste seconden) en aan het einde, zonder
     aftellen als "Volgende aflevering automatisch" uit staat; "Aftiteling kijken" zet hem weg tot het einde. Niet tijdens
     casten.
  2. **Knop Afleveringen** op de kaart (lijst-icoon): opent de seriepagina (`router.dismissTo`, terug als die er al onder
     ligt), die op het seizoen van de volgende aflevering opent. Tv: ←/→ over alle knoppen van de kaart
     (`upNextButtons`, aan het einde zonder Aftiteling kijken; dat liet eerder een focus op een verdwenen knop staan).
  3. **Volgende aflevering vooraf ophalen** zodra de kaart er staat (`loadPlayItem`, een minuut bewaard), zodat hij
     meteen start.
  Tests: `upNext.test.ts` (`upNextButtons`), `tvRemote.test.ts` (knoppen van de kaart); app 447 tests, typecheck
  (ook `--noUnusedLocals`) en de Android-bundel slagen.
- PR #208 aangemaakt 3 dec op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. Gemerged 3 dec op
  verzoek van de eigenaar ("Merge het maar als alles groen is"). De check `test` faalde eerst op `hls.test.ts` ("frees the
  conversion of a title the viewer moved on from"), niet door deze versie (server niet veranderd, groen op `main`): het
  testfilmpje van 30 s is op een snelle runner al omgezet voordat de test telt hoeveel omzettingen lopen. Eén keer
  opnieuw gestart: groen. Release niet gevolgd; de app verandert, dus de release bouwt de APK en het `.aab`. Los eindje:
  die test robuuster maken (langere testfilm of FFmpeg vasthouden) in een volgende versie.
  Op telefoon en Chromecast te bekijken: soepel krimpen (traag chip), het beeld in het kleine venster (op Android tekent
  een SurfaceView mogelijk geen afgeronde hoeken), en de knoppen met de afstandsbediening.
- Versie 0.20.19 in alle `package.json`'s, `app/app.json` (versionCode 20019) en beide lockfiles. De app verandert, dus de
  release bouwt de APK en het `.aab`. README bijgewerkt.

## Versie 0.20.20 (tv: kaart volgende aflevering, bovenbalk, persoonspagina)

- Eigenaar (4 dec): "Doe B maar, bouw het maar" (zie "Gemeld tijdens het testen"). Alleen de app, alleen de tv; telefoon
  ongewijzigd.
- **Geen "Skip credits" onder de kaart**: de overslaanknop alleen als de kaart er niet staat (`skipOffered` in
  `lib/upNext.ts`, getest), ook als het beeld klein is (de speler kreeg toen `upNext: null`).
- **Kleinere kaart (voorstel B)**: `UpNextPanel` op de tv 400 breed (hooguit 46 %), 40 van de rand: still 150 breed naast
  de tekst (soort/code/lengte, titel, 2 regels), knoppen 44 hoog met tekst 16. Het kleine beeld linksboven is op de tv
  50 % van het scherm (was 38 %, `shrunkFrame`) en blijft links van de kaart.
- Tests: `upNext.test.ts` (beeld links van de kaart, `skipOffered`); app 449 tests, typecheck (ook `--noUnusedLocals`)
  en de Android-bundel slagen. Op de Chromecast te bekijken.
- **Tv-bovenbalk zonder My list en Admin** (eigenaar 4 dec: "Ja bouw dat ook maar"; "admin weghalen op de tv want dat
  is eigenlijk niet nodig"): `TvTopBar` slaat verborgen tabbladen over (`hiddenTab` in `lib/tvHome.ts`, getest), zoals de
  tabbalk van de telefoon. Op de tv: Home, Films, Series, Genres, Zoeken en Account; het zoekicoon valt niet meer over
  een ander tabblad.
- **Persoonspagina op de tv**: Vidalune schuift zelf (`scrollsChildToFocus` uit): de rij met de focus met kop in het
  midden (`rowScroll`), opnieuw als de lay-out verandert (de biografie klapt dicht als hij de focus verliest); de
  biografie schuift naar boven.
- App 450 tests, typecheck (ook `--noUnusedLocals`) en de Android-bundel slagen. Op de Chromecast te bekijken.
- Versie 0.20.20 in alle `package.json`'s, `app/app.json` (versionCode 20020) en beide lockfiles. De app verandert, dus de
  release bouwt de APK en het `.aab`. Release `v0.20.19` was compleet. PR aangemaakt 4 dec op verzoek van de eigenaar
  ("Maak de PR maar"); geen sessielink in de tekst. Gemerged 4 dec door de eigenaar; release `v0.20.20` compleet (APK,
  `.aab`, beide `.deb`'s, `setup.exe`). Eigenaar (5 dec): "Alles is geupdate".

## Versie 0.20.21 (profielen)

- Eigenaar (5 dec): "Doe eerst profielen maar"; keuzes onder "Gemeld tijdens het testen" (Quick Setup, profielen en
  adaptieve kwaliteit). Website, telefoon, tv en server.
- **Opzet**: een profiel is een rij in `users` met `owner_id` (het account); de sessie onthoudt welk profiel kijkt
  (`sessions.profile_id`, leeg = hoofdprofiel; migratie `0035_profiles`). `request.user.id` is wie kijkt, dus voortgang,
  Verder kijken, gezien, kijklijst, favorieten, geschiedenis en voorkeuren zijn vanzelf per profiel. Wat bij het account
  hoort gaat via `accountOf(user)`: wachtwoord, ingelogde apparaten, bibliotheektoegang, Seerr (aanvragen op naam van het
  account), rol, auditlog, uitnodigingen, koppeling met vidalune.com en de limiet op zware leesrondes. Een profiel logt
  nooit zelf in (naam begint met `#`, geen wachtwoord; inloggen zoekt alleen accounts) en staat niet in Beheer >
  Gebruikers. Casten werkt met het profiel (het cast-token draagt wie kijkt, `resolveViewer`).
- **API** (`routes/profiles.ts`, Zod strikt): `GET /api/profiles`, `POST /api/profiles/select` (pincode als het profiel
  er een heeft en het niet het huidige is; 5 vrije pogingen per account, daarna steeds langer wachten),
  `POST/PATCH/DELETE /api/profiles[/:id]` (alleen vanaf het hoofdprofiel; hooguit 5 met het hoofdprofiel erbij; het
  hoofdprofiel kan niet weg en geen kinderprofiel zijn), en voor beheerders `GET /api/users/:id/profiles`,
  `DELETE …/profiles/:pid/pin` en `DELETE …/profiles/:pid`. `/api/auth/me` geeft `profile` (met `count`). Verwijderen
  wist wat het profiel keek en meldt apparaten die als dat profiel keken af. Auditlog `user.profile_*`.
- **Kinderprofiel** (6, 9, 12, 14 of 16): `LibraryScope.maxAge`; `scopeCondition` voegt bij `movies.libraryId`/
  `shows.libraryId` de leeftijd toe, `canSee(scope, lib, minAge)` en `canSeeFile` (bestanden via hun film of serie) voor
  losse controles. Titels zonder keuring zijn verborgen. Geen Seerr, nooit beheerder (ook op een beheerdersaccount),
  op een persoonspagina alleen titels uit de bibliotheek.
- **Keuring** (`services/ratings.ts`): TMDB `/movie/{id}/release_dates` en `/tv/{id}/content_ratings`; eerst NL, dan
  US, GB, DE, BE, FR, IE, AU, CA; omgezet naar een leeftijd (`ageOf`, bv. PG-13 → 13, TV-MA → 17, AL → 0). Opgeslagen
  bij het herkennen (`certification`, `min_age`, `rating_checked_at`); bestaande titels via `backfillRatings` (2 min
  na de start, daarna elk uur, 300 per keer); zonder keuring na een week opnieuw. Mislukt een vraag (anders dan
  404), dan later opnieuw. Accountservice: die twee paden toegestaan in `cloud/src/tmdb.ts`.
- **Website**: "Wie kijkt er?" (`pages/Profiles.tsx`) eenmaal per tabblad bij meer dan één profiel, en via het
  accountmenu ("Ander profiel"); pincode met 4 cijfers. Account > Profielen (`ProfileSettings`): toevoegen, naam,
  kleur, kinderprofiel, pincode zetten of weghalen, verwijderen. Beheer > Gebruikers: knop Profielen (pincode
  weghalen, verwijderen). Tabblad "Profiel" op Account heet nu "Account" (naast "Profielen").
- **App** (telefoon en tv): "Wie kijkt er?" (`app/profiles.tsx`) eenmaal per start (`profileGate`), op de tv ook weer na
  het half uur terug naar Home; Account: wie kijkt, Ander profiel, Profielen beheren (`app/account/profiles.tsx`).
- Tests: backend `profiles.test.ts` (11) en `ratings.test.ts` (4), cloud `tmdb.test.ts`, website `Profiles.test.tsx`
  en `lib/profiles.test.ts`, app `lib/profiles.test.ts`. Backend 737, frontend 441, app 454 tests; typechecks, lint
  (0 fouten, 4 bekende waarschuwingen) en de Android-bundel slagen. Op website, telefoon en tv te bekijken.
- Versie 0.20.21 in alle `package.json`'s, `app/app.json` (versionCode 20021) en beide lockfiles. App, server, website
  en accountservice veranderen. Na de release: eerst de accountservice bijwerken (anders geen keuring via
  vidalune.com en zien kinderprofielen niets), dan server en app.
- PR #210 aangemaakt 5 dec op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. Gemerged 5 dec
  op verzoek van de eigenaar ("Merge het maar als alles groen is"; alle checks groen). Release niet gevolgd.
- Eigenaar (5 dec): "Alles is geupdate" (accountservice, server en app op 0.20.21). Profielen op website, telefoon en
  tv nog te bekijken.
- Eigenaar (9 dec): "Profielen werken, pincode nog niet getest". Pincode nog te testen.

## Versie 0.20.22 (gezien bij 90 %, aftiteling van films, "Kijk ook dit", lijnen onder de tv-menubalk)

- Eigenaar (5 dec): "Ik denk dat we de outro detectie toch terug moeten zetten", daarna "We zetten het terug naar 90%, en
  de outro detectie moet verbeterd worden want nu bij een film duurde het alsnog te lang voor de aftiteling", "En als er
  een films klaar is wil ik dat je uit speler gaat", de kaart van de aftiteling ook voor films ("kijk ook dit rechts
  onder"), voorbeeld goedgekeurd ("Ja ziet er goed uit"), en de lijnen onder de tv-menubalk (foto). "Ja bouw het maar".
  Les: eerst voorstellen en vragen, pas bouwen als de eigenaar het zegt ("Je gaat te snel", "Eerst vragen voordat we
  gaan bouwen he").
- **Gezien bij 90 %** (`COMPLETION_THRESHOLD` 0.9, was 95 % of eerder vanaf het begin van een zekere aftiteling sinds
  0.20.15); de aftiteling telt niet meer mee (`creditsStartOf` weg).
- **Aftiteling van films eerder** (`creditsLeadIn` in `segments/visual.ts`, alleen films, `MOVIE_DETECTION_VERSION` 2:
  alle films één keer opnieuw): vindt de server de rollende tekst (kaarten), dan loopt hij terug over een opgemaakt stuk
  ervoor (namen over het beeld of over tekeningen), met hooguit 15 s beeld zonder tekst tussen de namen en hooguit 6
  minuten; minstens 15 s, 3 beelden met tekst en 40 % tekst. Daarna de begintijd precies met 2 beelden per seconde.
- **"Kijk ook dit" aan het einde van een film** (website, telefoon en tv; niet tijdens casten): `GET
  /api/movies/:id/suggestion` (ingelogd, toegang tot de film; `services/suggestion.ts`): het volgende deel uit dezelfde
  TMDB-collectie dat op de server staat en nog niet gezien is, anders de meest vergelijkbare film die nog niet gezien is
  (`similarItems`), altijd binnen de toegang van de kijker (bibliotheken, leeftijd van een kinderprofiel). Vanaf het
  begin van de aftiteling (of de laatste 12 s zonder bekende aftiteling, `movieEndWindow`) krimpt het beeld naar
  linksboven en staat rechtsonder de kaart: Afspelen (nooit vanzelf), Aftiteling kijken (beeld weer groot) en ✕ (terug
  naar de filmpagina). Een scène na de aftiteling speelt groot. Aan het einde sluit de speler en ga je terug naar de
  filmpagina (het scherm "Afgelopen" alleen nog bij de laatste aflevering van een serie). Tv: ←/→ tussen de knoppen,
  Terug = ✕ (`upNextBackLeaves`, knop `leave`). Website `WatchThisToo`, app `MovieEndPanel`.
- **Tv: lijnen onder de menubalk op Home**: het verloop over de hero zat in de balk (60 hoog) en was 100 hoog; het staat
  nu als eigen laag van 130 hoog die tot niets uitloopt, en de balk heeft geen `elevation` meer (schaduwlijn). Oorzaak
  niet op een echte tv bevestigd; op de Chromecast te bekijken.
- Tests: backend (90 %, opgemaakt begin van de aftiteling: faalt op de oude code, `creditsLeadIn`, voorstel: collectie,
  vergelijkbaar, gezien overslaan, kinderprofiel, geen toegang), website (`movieEndWindow`, kaart bij de aftiteling met
  Afspelen, Aftiteling kijken en sluiten aan het einde), app (`movieEndWindow`, `movieEndButtons`, tv-toetsen). Backend
  742, frontend 444, cloud 242, app 457 tests; typechecks, lint (0 fouten, 4 bekende waarschuwingen), website-build en
  de Android-bundel slagen.
- Versie 0.20.22 in alle `package.json`'s, `app/app.json` (versionCode 20022) en beide lockfiles. App, server en website
  veranderen. Na de release: server en app bijwerken (de accountservice levert de website mee, dus ook die).
- Op echte apparaten te bevestigen: een film met een opgemaakt begin van de aftiteling (begint de kaart nu goed),
  de kaart op telefoon en tv, sluiten aan het einde, en de lijnen op de tv.
- PR #211 aangemaakt 5 dec op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. Release
  `v0.20.21` was compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`). De eigenaar merget zelf.
  Gemerged 5 dec op verzoek van de eigenaar ("Merge het maar als alles groen is"; alle checks groen). Release niet
  gevolgd. Eigenaar (5 dec): alles bijgewerkt (server, accountservice, app); de app wacht op goedkeuring van Google.

## Versie 0.20.23 (tv: meer schaduw, filters inklappen, gezien per aflevering; labels "Nieuw")

- Eigenaar (5 dec): schaduw goedgekeurd ("Ja dat is goed"), filters op de genrepagina inklappen, en "Maak het maar en neem
  iets van de planning mee zodat we fixes en verbetering en nieuwe features tegelijkertijd doen" (gekozen: de haperende
  servertest, labels op posters; daarna "per aflevering aangeven dat je die bekeken hebt", op de tv met een knop onder de
  afleveringen: "doe maar gewoon een optie om naar beneden te doen"). AirPlay laten liggen (zie "Casten kan niet op een
  iPhone").
- **Meer schaduw onder de tv-menubalk op Home**: verloop volledig dekkend en 110 onder de balk (`SHADE_BELOW`,
  `TvTopBar.tsx`).
- **Filters op de genrepagina inklappen** (tv): zodra een poster de focus krijgt, klappen titel, uitleg en filters in tot
  één regel ("‹ Alle genres" met genre · bron · soort), vloeiend (`LayoutAnimation`); de focus op die regel klapt ze weer
  uit (`genreHeaderFolded`/`genreHeaderLine` in `lib/genreHeader.ts`). Telefoon: het blok schuift mee met de lijst
  (`ListHeaderComponent`).
- **Haperende servertest** (`hls.test.ts`, "frees the conversion of a title the viewer moved on from"): eigen testfilm van
  300 s en 30 s vooruit omzetten, zodat de omzetting nog loopt als de test telt; niet meer afhankelijk van de snelheid van
  de runner.
- **Labels "Nieuw" en "Nieuwe aflevering"** op posters (website, telefoon en tv): film of serie in de laatste week
  toegevoegd: "Nieuw" (weg als de film gezien is); een serie met een nieuwe aflevering in de laatste week: "Nieuwe
  aflevering" (weg als alles gezien is). `newLabel` in `lib/newLabel.ts` (zelfde bestand in `frontend/` en `app/`); de
  server geeft bij een serie nu ook `showAddedAt` (wanneer de serie zelf kwam). Op de tv niet op de poster met de focus
  (daar staan de details).
- **Gezien per aflevering op de tv**: één stap omlaag onder de rij afleveringen een knop "S01E05 markeren als gezien" (of
  "niet gezien") voor de gekozen aflevering (`EpisodeWatchButton` in `TvDetail.tsx`, `episodeWatchButton` in
  `lib/tvDetail.ts`); verandert meteen, terug als de server weigert. Telefoon en website hadden al een vinkje per
  aflevering.
- **Knop op de seriepagina zei altijd "Verder met"** (eigenaar 5 dec, foto van 12 12 12 op de tv: "Continue with S01E01"
  terwijl er nog niets gekeken was). De app (telefoon en tv) heeft nu dezelfde teksten als de website (`seriesAction` in
  `lib/series.ts`, getest): "S01E01 afspelen", "S01E03 hervatten" met "Vanaf begin" ernaast, "Volgende afspelen: S01E04"
  of "Opnieuw kijken vanaf S01E01".
- **Film of serie verwijderen** (eigenaar 5 dec: "Het verwijderen van een film of serie kan ik nog niet via de tv doen
  [...] alleen de beheerders"; "Een beheerder moet altijd de mogelijkheid hebben om iets te kunnen verwijderen, zet het bij
  de 3 puntjes menu"; "Het verwijderen moet altijd bij radarr en sonarr gebeuren, maar verwijder ook de request in
  vidalune zodat het altijd mogelijk is om het opnieuw op te vragen"). In het ⋯-menu op film- en seriepagina (website,
  telefoon en tv), alleen beheerders, altijd (ook met verwijderen uit in Opschonen): de film, de hele serie of één seizoen,
  na een vraag. Server `POST /api/admin/titles/delete` (`routes/titles.ts`, Zod strikt, `confirm: true`): eerst
  Radarr/Sonarr (titel weg met bestanden, `deleteFiles=true`; bij een seizoen zet Sonarr die afleveringen op niet
  zoeken, `episode/monitor`); mislukt dat, dan wordt niets verwijderd. Gekoppeld via TMDB-/TVDB-id (`findItem`). Daarna
  de rest van de bestanden zelf (`deleteFiles` zonder opschoonlijst), de aanvraag weg in Seerr (`forgetDeleted`: alle
  aanvragen geannuleerd en Seerr vergeet de titel, ook als hij beschikbaar was) en in Vidalune's eigen lijst; niet als
  iemand het nu kijkt (409). Daarna een scan; kijkgeschiedenis 90 dagen bewaard. Auditlog `title.deleted`. Website
  `AdminItemMenu` (keuze seizoen in een lijst), app `DeleteTitle` in `AdminTitleMenu` (keuzes als rijen, op de tv met de
  pijltjes). Niet: losse aflevering verwijderen. Tests: backend `title-delete.test.ts` (8), website
  `AdminItemMenu.test.tsx` en `deleteTitle.test.ts`, app `adminItem.test.ts`.
- Tests: `genreHeader.test.ts`, `newLabel.test.ts` (website en app), `tvHome.test.ts`, `tvDetail.test.ts`,
  `components.test.tsx`, `hls.test.ts`. Backend 742, frontend 448, cloud 242, app 467 tests; typechecks en lint (0 fouten,
  4 bekende waarschuwingen; `.claude/worktrees` overgeslagen) slagen. Op de tv te bekijken.
- Versie 0.20.23 in alle `package.json`'s, `app/app.json` (versionCode 20023) en beide lockfiles. App, server en website
  veranderen. Na de release: server, accountservice (website) en app bijwerken.

- PR #212 aangemaakt en gemerged 5 dec op verzoek van de eigenaar ("Maak de pr en als alles groen is mag je het pushe";
  alle checks groen). Eigenaar (6 dec): release compleet.

## Versie 0.20.24 (aftellen vloeiend, melding bij een nieuwe versie)

- Eigenaar (6 dec): "dat aftellen gaat nu per seconden naar voren ik wil dat smooth gaat" (de knop "Volgende aflevering"
  op de kaart rechtsonder). Daarna, na het voorstel: release `v0.20.23` compleet, dus bouwen.
- App (telefoon en tv): de vulling loopt op de native thread (`Animated`, `scaleX`, lineair) elke seconde naar het einde
  van die seconde (`countdownAhead` in `lib/upNext.ts`), dus één doorlopende lijn die vol is als de volgende aflevering
  start. Was een sprong per seconde. Op pauze wacht het aftellen en stopt de vulling aan het einde van die seconde.
- Website (`UpNext.tsx`): had al een overgang van 1 s maar liep een seconde achter (nooit vol); nu zelfde doel als de app
  (`useCountdownFill`, eerst tekenen waar hij is en dan doorlopen).
- Tests: `countdownAhead` (app), kaart op de website loopt naar het einde van de seconde. Op telefoon en tv te bekijken.
- **Melding bij een nieuwe versie** (eigenaar 6 dec: "zodra ik de accountservice update dat er dan bij elke aparte
  vidalune server die draait een melding rechtsboven naast de account dat er een nieuwe versie is"; na het voorstel
  "Ja bouw het maar"). Meegenomen in 0.20.24 (die had nog geen PR).
  - Accountservice: het antwoord op de heartbeat geeft `release: { version, url }` (zijn eigen versie, dus de nieuwste).
  - Server: `UpdateChecker.learn` neemt dat over (geen extra verzoek); een niet-gekoppelde server vraagt het bij de start
    en daarna één keer per dag (`start()`, ook als niemand het Dashboard opent). Weet hoe hij geïnstalleerd is
    (`installKind`: `VIDALUNE_PACKAGE` deb/windows/docker, nu ook in de `Dockerfile`, anders `/.dockerenv`).
    `GET /api/admin/update` (alleen beheerder). Schakelaar in Beheer > Server blijft gelden.
  - Website: `UpdateNotice` rechtsboven naast Account (ook in de mobiele balk), alleen beheerders: rondje met pijl,
    venster met huidige versie, commando voor Docker of `.deb` (kopiëren), voor Windows de installer, "Wat is er nieuw"
    (vidalune.com/install) en "Niet nu" (per browser, tot een nog nieuwere versie). Tekst op het Dashboard verwijst ernaar.
  - App (telefoon, alleen beheerders, niet op de tv): `UpdateBadge` naast de castknop op Home, met hetzelfde venster
    (`dialog.alert`); "Niet nu" per toestel.
  - Tests: backend (heartbeat → melding, alleen beheerder, geen extra verzoek; `learn`, `installKind`), cloud (heartbeat
    geeft de versie), website `UpdateNotice.test.tsx`, app `update.test.ts`. Backend 753, frontend 457, cloud 242, app
    478 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen.
- **Meegenomen uit de planning** (eigenaar 6 dec: "Doe maar 1 tot 3"):
  1. **Melding in het Windows-icoon**: de server zet een nieuwere versie in het statusbestand van het icoon
     (`update` in `TrayStatus`, `trayUpdate`); het icoon toont één keer per versie een melding (onthouden in
     `update-noticed` in de datamap, ook na een herstart; klikken opent `/download/windows` van vidalune.com) en een
     menuregel "Vidalune x.y.z installeren". Alleen een gewoon versienummer wordt overgenomen. Gecompileerd met Mono;
     op een echte Windows-pc te bekijken.
  2. **Losse eindjes van 0.20.18**: vooraf klaarzetten (ondertitels, keyframes) wacht nu ook op de voorbeeldbeelden
     (`otherWork` in `SubtitlePrefetcher`, wacht `other`), dus nooit twee leesrondes tegelijk; test op de echte koppeling
     in de server. Test voor index en bladen van de voorbeeldbeelden met het cast-token (alleen dat bestand).
  3. **Titel meteen** ook vanuit Verder kijken (de film, of de serie van een aflevering zonder de still als achtergrond)
     en catalogustitels (de eigen pagina als hij er is, anders de aanvraagpagina, die nu ook meteen titel en poster
     toont). Website: `useCatalogPrefetch`, `ContinueCard`; app: `continuePreview`/`catalogPreview` in `lib/preview.ts`.
  Backend 758, frontend 458, cloud 242, app 480 tests; typechecks, lint (0 fouten, 4 bekende waarschuwingen) en de
  website-build slagen.
- Versie 0.20.24 in alle `package.json`'s, `app/app.json` (versionCode 20024) en beide lockfiles. App, server, website
  en accountservice veranderen. Na de release: eerst de accountservice bijwerken, dan server en app. Pas vanaf 0.20.24
  zien servers de melding; oudere servers zien hem niet.
- PR #213 aangemaakt 7 dec op verzoek van de eigenaar ("Maak de pr"); geen sessielink in de tekst. Gemerged door de
  eigenaar (7 dec). Release niet gevolgd.

## Versie 0.20.25 (aftellen zonder stops, datum van de volgende aflevering)

- Eigenaar (7 dec): het aftellen stopte elke seconde even ("hij stopt nu een paar milliseconden om op dezelfde snelheid
  van de timer te blijven"), en onder de serienaam in klein grijs wanneer de volgende aflevering komt ("doe alleen maar de
  dag en datum voor de rest niks"). Toestemming: "woensdag na 10 uur er aan te beginnen"; gebouwd 9 dec.
- **Aftellen**: oorzaak: elke seconde startte een nieuwe animatie van precies 1000 ms, en de tik van de timer komt altijd
  iets later, dus de vulling stond elke seconde even stil. Nu één doorlopende animatie van waar de vulling staat tot vol,
  over de seconden die over zijn; die start alleen opnieuw bij pauze/verder of als het aftellen springt (opnieuw begint,
  ander getal; een timer die wat te laat tikt telt niet, `countdownJumped`). Op pauze blijft de vulling staan waar hij
  is en gaat daarna daar verder. App (telefoon en tv): `UpNextPanel` (`running`), `countdownGlide`/`glideAt`/
  `countdownJumped` in `lib/upNext.ts` (vervangt `countdownAhead`). Website: `useCountdownFill` in `UpNext.tsx`, één
  CSS-overgang over de resterende tijd, logica in `lib/countdown.ts`.
- **Datum volgende aflevering**: de server bewaart `next_episode_to_air.air_date` van TMDB bij het ophalen van de
  metadata (`shows.next_air_date`, migratie `0036_next_air_date`, `nextAirDateOf` in `metadata.ts`; niets bij een
  afgelopen of geannuleerde serie) en geeft `nextAirDate` mee bij de serie en de posters (`ShowCard`). Openen van een
  serie haalt de metadata al vers op, dus de datum loopt mee. Website, telefoon en tv tonen hem met `nextAirDay`
  (`lib/nextAir.ts`, zelfde bestand in `frontend/` en `app/`, eigen dag- en maandnamen zodat alles gelijk is):
  "vandaag", "morgen", binnen een week "wo 9 dec", verder weg "14 jan" (een jaar of meer weg met jaartal); voorbij of
  geen datum: niets. Seriepagina: "Nieuwe aflevering wo 9 dec" onder de feiten (website, telefoon, tv-detailpagina);
  poster: "Nieuw: wo 9 dec" in plaats van het jaar (website, telefoon, tv; op de tv ook in de details bij focus).
  Geen afleveringsnummer.
- Tests: backend (datum bewaard en in serie/poster, afgelopen serie niets: `metadata.test.ts`), website
  (`countdown.test.ts`, `nextAir.test.ts`, kaart blijft één animatie en stopt bij pauze, seriepagina en poster), app
  (`upNext.test.ts`, `nextAir.test.ts`, `tvHome.test.ts`). Backend 760, frontend 467, cloud 242, app 487 tests;
  typechecks en lint (0 fouten, 4 bekende waarschuwingen; `.claude/worktrees` overgeslagen) slagen.
- Versie 0.20.25 in alle `package.json`'s, `app/app.json` (versionCode 20025) en beide lockfiles. App, server en website
  veranderen. Na de release: server, accountservice (website) en app bijwerken. Op telefoon en tv te bekijken.
- PR #214 aangemaakt 9 dec op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. Release
  `v0.20.24` was compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`). De eigenaar merget zelf.
  Gemerged 9 dec door de eigenaar. Release niet gevolgd. Na de release: server, accountservice (website) en app bijwerken.
- Eigenaar (9 dec): "Alles is geupdate" (server, accountservice en app op 0.20.25). Aftellen en datum op telefoon en
  tv nog te bekijken.

## Versie 0.20.26 (catalogus van TMDB en aanvragen via Sonarr/Radarr, Seerr als opvang; stap 1 en 2 van Seerr eruit)

- Eigenaar (9 dec): "Ja doe maar", na het voorstel om Seerr in drie stappen eruit te halen (zie "Seerr eruit" onder
  "Gemeld tijdens het testen"); daarna "Doe stap 1 en 2 samen maar zolang er maar seerr tijdelijke opvang is, daarna
  kunnen we seerr weg halen als alles werkt". Later besloten (9 dec): Seerr blijft als keuze naast Vidalune; stap 3 wordt
  een opruimronde (zie "Seerr eruit" onder "Gemeld tijdens het testen").
- **Stap 1, catalogus van TMDB**: `DiscoverCatalog` (`services/discover-catalog.ts`) haalt rijen (trending, populair,
  binnenkort, genres), zoeken buiten de bibliotheek, de pagina van een titel en vergelijkbare titels bij TMDB (eigen
  sleutel of via vidalune.com, eigen wachtrij, taal van de kijker); rijen 30 minuten, details 10 minuten bewaard.
  Kan TMDB niet gevraagd worden (vidalune.com nog niet bijgewerkt, of plat) en is Seerr gekoppeld, dan komt de catalogus
  van Seerr zoals voorheen: de volgorde van bijwerken (accountservice/server) maakt dus niet meer uit. Accountservice:
  `/trending/all/day`, `/discover/movie|tv`, `/search/multi`, `/{type}/{id}/recommendations` toegestaan (Zod strikt).
- **Stap 2, aanvragen zonder Seerr**: Beheer > Koppelingen > "Wie aanvragen afhandelt" (website en app): Seerr
  (standaard, niets verandert vanzelf) of Vidalune (Sonarr en Radarr), met per dienst een kwaliteitsprofiel en map
  (alleen wat Radarr/Sonarr hebben, gecontroleerd) en "Aanvragen van iedereen meteen goedkeuren"
  (`requests` in de instellingen; `GET/PUT /api/admin/requests`, `GET /api/admin/requests/:service/options`, alleen
  beheerder, Zod strikt, auditlog). `RequestDesk` (`services/requests.ts`): bewaart de aanvraag zelf (tabel
  `seerr_requests` met `via`, `seasons`, `error`; `seerr_id` mag leeg; migratie `0037_requests_vidalune`), beheerder
  keurt goed (website en app, Aanvragen) en dan stuurt Vidalune hem naar Radarr (`POST /movie`, zoekt meteen) of Sonarr
  (`POST /series` met alleen de gekozen seizoenen gevolgd, TVDB-id van TMDB; bestaande serie: seizoenen erbij en
  `SeriesSearch`). Beheerder altijd meteen goedgekeurd. Weigert Radarr/Sonarr hem: "Mislukt" met de reden, "Goedkeuren"
  probeert opnieuw. Status volgt uit de bibliotheek en de wachtrij van Sonarr/Radarr (zelfde voortgangsbalk). Annuleren
  haalt alleen de aanvraag weg. Seerr als opvang: overstappen neemt de via Seerr gedane aanvragen over (Seerr zelf
  ongemoeid), terugzetten stuurt nieuwe aanvragen weer naar Seerr, en zonder ingestelde Radarr/Sonarr gaat die soort
  naar Seerr. Tv ongewijzigd (heeft geen Beheer).
- Niet in deze versie: melding aan de aanvrager als het er staat, quotum per gebruiker anders dan 20 per uur, keuze
  van profiel per aanvraag, anime-type in Sonarr. Niet tegen een echte Sonarr/Radarr getest (nagebootst): op de eigen
  server te bevestigen (Sonarr 3 vraagt een taalprofiel; Vidalune neemt dan het eerste).
- Tests: backend `discover-catalog.test.ts` (6), `requests-vidalune.test.ts` (8: instellingen alleen beheerder en
  gecontroleerd, wachten en goedkeuren naar Radarr met voortgang, serie met gekozen seizoenen en bestaande serie,
  geweigerd en opnieuw, afwijzen/annuleren zonder Radarr, overnemen uit Seerr en terug, Radarr weg dan Seerr, catalogus
  van Seerr als TMDB faalt), cloud `tmdb.test.ts`, website `RequestHandling.test.tsx`, app `adminSettings.test.ts` en
  `admin.test.ts`. Backend 774, frontend 468, cloud 243, app 489 tests; typechecks, lint en website-build slagen.
- Versie 0.20.26 in alle `package.json`'s, `app/app.json` (versionCode 20026) en beide lockfiles. Server, website,
  app en accountservice veranderen. Na de release: accountservice en server bijwerken (volgorde maakt niet uit), app.
- PR #215 aangemaakt 9 dec op verzoek van de eigenaar ("Maak de PR maar"), met stap 1; stap 2 erbij op dezelfde PR.
  Geen sessielink in de tekst. Release `v0.20.25` was compleet. De eigenaar merget zelf.
  Gemerged 9 dec op verzoek van de eigenaar ("Merge de PR maar als alles groen is"; alle checks groen). Release niet
  gevolgd.

## Versie 0.20.27 (teksten volgen wie aanvragen afhandelt)

- Eigenaar (9 dec, drie screenshots: aanvraagvenster "This movie is requested through Seerr", genrepagina "Seerr catalog"
  en het paneel "Who handles requests" onderaan Koppelingen): "De optie om te kiezen tussen vidalune en seerr moet boven
  aan komen [...] de rest moet veranderd worden omdat als je niet seerr geselecteerd hebt dan klopt het niet meer";
  na het voorstel "Ja bouw het maar". Grootste deel van de opruimronde (stap 3); nog over: nieuwe installaties standaard
  Vidalune.
- Beheer > Koppelingen (website en app): "Wie aanvragen afhandelt" bovenaan, dan Seerr ("alleen nodig als aanvragen naar
  Seerr gaan, of als opvang"), dan Sonarr en Radarr.
- Server: `/api/seerr` geeft ook `via` (per soort: `seerr`, `vidalune` of null) en `instant` (beheerder, of "meteen
  goedkeuren" aan). Aanvraagvenster (website `requestHint` in `RequestDialog.tsx`, app `requestHint` in
  `lib/discover.ts`, film en seizoenen): bij Seerr "De aanvraag gaat naar Seerr; de beheerder beslist", bij Vidalune
  "Een beheerder keurt de aanvraag goed; daarna stuurt Vidalune hem naar Radarr/Sonarr" of "gaat meteen naar …".
- Teksten zonder Seerr waar het niet om Seerr gaat (Engels en Nederlands, website en app): genrepagina "Catalogus",
  "De catalogus is niet beschikbaar"; annuleren en "Alle aanvragen"; Gebruikers "Aanvragen", "Mag de catalogus zien en
  films en series aanvragen", "Geen aanvragen"; auditlogboek "Titel aangevraagd", "Aanvraag goedgekeurd" enz.; server
  "Aanvragen staan uit voor je account". Seerr-specifiek blijft (Seerr-koppeling, opnieuw aanvraagbaar maken, "Niet meer
  bij Seerr", "Seerr-koppeling gewijzigd").
- Tests: backend (`via`/`instant` in `seerr.test.ts` en `requests-vidalune.test.ts`), website (`RequestDetail.test.tsx`:
  Radarr na goedkeuren, Sonarr meteen, Seerr), app (`requestHint`). Backend 774, frontend 470, app 490 tests;
  typechecks en lint slagen.
- Eigenaar (9 dec): "Misschien iets extra's meenemen wat hier bij kan?"; na het voorstel "Doe 1 tot en met 5 maar, bouw
  het maar". Gebouwd (website, telefoon en tv):
  1. **Melding aan de aanvrager**: tabel `user_notices` (migratie `0038_request_notices`, `UserNotices` in
     `services/user-notices.ts`, 90 dagen bewaard). Staat een aangevraagde titel op de server (`RequestDesk.settle`,
     één keer per aanvraag via `seerr_requests.told_at`), of wijst een beheerder hem af, dan een melding.
     `RequestDesk.sweep()` kijkt na elke scan en elk kwartier (ook zonder dat iemand een lijst opent; Seerr-aanvragen
     hooguit 20 per ronde). `GET /api/notices`, `POST /api/notices/read` (ingelogd, Zod strikt, per account; een
     kinderprofiel ziet niets). Website: belletje naast Account (`NoticeBell`), alleen als er meldingen zijn; telefoon:
     belletje op Home (`NoticeBadge`), tv en telefoon: regel Meldingen onder Account; scherm `notices.tsx`. Tikken
     opent de titel hier, anders de aanvraagpagina. Bij de upgrade krijgen al beschikbare aanvragen geen melding.
  2. **Nieuwe installaties standaard Vidalune** (`DEFAULT_REQUESTS.via`); migratie 0038 zet `requests` op Seerr voor
     een server die al gebruikers heeft. Zolang Radarr/Sonarr geen profiel en map hebben gaat alles naar Seerr. Seerr
     overnemen gebeurt nu zodra Vidalune echt aanvragen aanneemt (`vidaluneActive`), niet alleen bij omzetten van de
     keuze. Website: "Koppel eerst {name} hieronder" (paneel staat nu bovenaan).
  3. **Melding aan beheerders bij een nieuwe aanvraag die wacht** (`requestNew`, standaard aan, Beheer > Meldingen en
     Discord), via Vidalune en via Seerr; niet als hij meteen goedgekeurd is.
  4. **Reden bij afwijzen**: `POST …/decline` neemt optioneel `{ reason }` (Zod strikt, hooguit 300 tekens);
     `seerr_requests.decline_reason`, in de eigen lijst (`declineReason`) en in de melding. Website: venster met
     tekstveld; app: venster met veld in Beheer > Aanvragen.
  5. **Anime in Sonarr**: Japanse animatie volgens TMDB (genre Animation en taal `ja` of land JP, `isAnime`) gaat als
     `seriesType: 'anime'` naar Sonarr.
  Tests: backend `requests-vidalune.test.ts` (melding één keer na scan/lijst, alleen voor de aanvrager, lezen,
  afwijzen met reden, beheerdersmelding, standaard nieuw/bestaand via de migratie, anime), website
  `NoticeBell.test.tsx`, `Requests.test.tsx` (afwijzen met reden, reden in eigen lijst), app `notices.test.ts`.
  Backend 780, frontend 473, cloud 243, app 492 tests; typechecks, lint en website-build slagen. Niet tegen een echte
  Sonarr getest (anime).
- Versie 0.20.27 in alle `package.json`'s, `app/app.json` (versionCode 20027) en beide lockfiles. Server, website en app
  veranderen.
- PR #216 aangemaakt 9 dec op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. Gemerged 9 dec
  op verzoek van de eigenaar ("Merge het maar als alles groen is"; alle checks groen). Eigenaar (9 dec): "Alles is
  geupdate". Meldingen, reden bij afwijzen en anime nog te bekijken met een echte Sonarr/Radarr.

## Versie 0.20.28 (vensters vanuit de bovenbalk, voortgang bij snel wisselen van kwaliteit)

- Eigenaar (9 dec, screenshot van het meldingenvenster bovenin half buiten beeld: "denk dat dit de issue is"; daarna
  "Ja bouw het maar"). Oorzaak: de bovenbalk heeft `backdrop-blur`, waardoor een `fixed` venster dat daarin geopend wordt
  de balk als kader krijgt; het venster stond gecentreerd op de 64 hoge balk, bovenkant buiten beeld. Gold voor het
  meldingenvenster (0.20.27) en het venster van een nieuwe versie (0.20.24). Nu tekent `Modal` zich met `createPortal`
  op de pagina zelf (`document.body`), dus elk venster staat in het midden van het scherm, waar het ook geopend wordt.
  Alleen de website. Test (`components.test.tsx`) faalt op de oude code. Frontend 474 tests, typecheck en lint (0 fouten,
  4 bekende waarschuwingen) slagen. Los hiervan: het strookje onder de zijbalk van Beheer (nog niet bouwen).
- Oude meldingen na de update ("Oppenheimer is here now, 2 minutes ago"): bij de eerste ronde telden Seerr-aanvragen
  die al beschikbaar waren maar nog niet als beschikbaar bewaard stonden als nieuw. Eenmalig; niet aangepast.
- **Voortgang kwijt bij snel achter elkaar wisselen van kwaliteit** (eigenaar 10 dec: "Als iemand vaak of snel achter
  elkaar de kwaliteit verandert dan verliest hij zijn voortgang van een film of serie"). Oorzaak (website, telefoon en
  tv): een wissel nam de plek van de speler, maar de nieuwe stream zegt 0 tot hij op zijn plek is. Wisselde iemand
  opnieuw voordat die speelde, dan begon de film op 0, en pauzeren of opslaan in die tussentijd bewaarde 0 als
  hervatpunt. Nu houdt de speler de plek vast vanaf het begin van een wissel tot de nieuwe stream speelt (`heldAt`) en
  slaat hij de plek op waar een nieuwe stream heen gaat in plaats van 0 (`carryPosition` in `lib/streamSwitch.ts`,
  zelfde in `frontend/` en `app/`). Geldt ook voor Stemmen en een ander audiospoor. Niet tijdens casten (de tv
  bepaalt). Tests: `streamSwitch.test.ts` (website en app) en `Player.test.tsx` (720p, Origineel, 480p snel na
  elkaar: de laatste stream begint op 50 en er wordt niets onder 50 bewaard; faalt op de oude code). Frontend 476,
  app 493 tests, typechecks en lint (website 0 fouten, 4 bekende waarschuwingen) slagen. Op telefoon en tv te bekijken.
- **Meegenomen uit de planning** (eigenaar 10 dec: "Ja doe 1 tot 3 maar maken"; Bazarr bewust als eigen versie 0.20.29,
  nog niet bouwen tot hij het zegt):
  1. **Losse aflevering verwijderen** (website, telefoon en tv, ⋯-menu, alleen beheerders): na de keuze van een seizoen
     een tweede keuze "Het hele seizoen" of een aflevering (alleen afleveringen met een bestand). Server
     `POST /api/admin/titles/delete` met `episode` (id in Vidalune, Zod strikt; niet samen met `season`, niet bij een
     film, moet bij die serie horen). Sonarr zoekt die ene aflevering niet meer (`episode/monitor`); daarna de rest van
     het bestand zelf, zoals bij een seizoen. De aanvraag blijft staan (de rest van het seizoen staat er nog). Auditlog
     "Serie · S01E02". Website `AdminItemMenu` (haalt het seizoen op), app `DeleteTitle` (rijen, op de tv met de
     pijltjes), `episodeChoices`. App `EpisodeSummary` kreeg `fileId` (gaf de server al).
  2. **Strookje onder de zijbalk van Beheer**: de ruimte onderaan (`pb-16` van `<main>`) zit in Beheer nu in de kolom met
     de inhoud (`md:-mb-16` op de lay-out, `md:pb-16` op de inhoud), dus de zijbalk loopt door tot de onderkant.
     Niet in een echte browser bekeken.
  3. **Aftiteling van films met de hand** (website en app, Beheer > Intro's en aftiteling > Films): lijst van alle films
     met wat gevonden is (zoeken, hooguit 50 tegelijk), per film aftiteling en scène erna zetten, of "geen aftiteling";
     correctie weghalen zoekt hem opnieuw. Server: kolom `movie_segments.manual` (migratie `0039_movie_credits_manual`),
     `GET /api/admin/segments/movies`, `PUT`/`DELETE /api/admin/segments/movies/:id` (alleen beheerder, Zod strikt,
     controles tegen de lengte, scène erna pas na de aftiteling, auditlog). De herkenning laat een handmatige film met rust
     (ook bij "Alles opnieuw analyseren" en een ander bestand, zoals bij afleveringen); de speler biedt hem aan. Niet
     gedeeld met vidalune.com (delen gaat per seizoen).
  Tests: backend `title-delete.test.ts` (aflevering, Sonarr, weigeren) en `movie-credits.test.ts` (lijst, zetten, blijft
  bij opnieuw analyseren, controles, alleen beheerder, weghalen), website `AdminItemMenu.test.tsx`, `deleteTitle.test.ts`,
  `AdminLayout.test.tsx`, `Segments.test.tsx`, app `adminItem.test.ts`, `segmentEdit.test.ts`, `adminPages.test.ts`; de
  nieuwe falen op de oude code. Backend 786, frontend 480, cloud 243, app 497 tests; typechecks, lint (0 fouten, 4 bekende
  waarschuwingen) en de Android-bundel slagen. Op website, telefoon en tv te bekijken.
- **Meer genres** (eigenaar 10 dec: "We moeten trouwens ook meer genres hebben want er zijn naar mijn mening te weinig
  genres"; na het voorstel "Ja bouw het maar in 0.20.28, met een paar extra rijen"). De catalogus had een vaste lijst van
  12 rijen (8 filmgenres, 4 seriegenres), en de genrepagina, het menu Genres en de filters gebruikten die. Nu
  `CATALOG_GENRES` (website `components/Discover.tsx`, app `lib/discover.ts`, zelfde lijst): alle genres van TMDB, 19 voor
  films en 14 voor series (Talkshow en Nieuws weggelaten), op de genrepagina, in het menu Genres en het genrefilter
  (website), en op het genrescherm van de app (telefoon en tv), alfabetisch; een genre alleen als er titels zijn. Home
  kreeg vijf rijen erbij: Avontuur, Misdaad en Romantiek (films), Animatie en Documentaire (series). Nederlandse namen
  zoals TMDB ze geeft waar die bestaan (Fantasie, Historie), zodat ze samengaan met de genres uit de bibliotheek. Server
  ongewijzigd (vroeg TMDB al per genre-id). Tests: website `Discover.test.tsx` (alle genres, namen in beide talen, rijen
  op Home), app `discover.test.ts`. Frontend 483, app 499 tests; typechecks en lint (0 fouten, 4 bekende
  waarschuwingen) slagen.
- Versie 0.20.28 in alle `package.json`'s, `app/app.json` (versionCode 20028) en beide lockfiles. Server, website en app
  veranderen. Na de release: server, accountservice (website) en app bijwerken.
- PR #217 aangemaakt 11 dec op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. Gemerged 11 dec
  op verzoek van de eigenaar ("Merge het maar als alles groen is"; alle checks groen). Release niet gevolgd.

## Versie 0.20.29 (Bazarr: betere ondertitels)

- Eigenaar (12 dec): "Begin maar met Bazarr voor 0.20.29". Server, website, telefoon en tv.
- **Koppeling**: Beheer > Koppelingen > Bazarr (website en app, alleen beheerder): adres en API-sleutel (alleen op de
  server, nooit terug naar browser of app; opgeslagen sleutel alleen naar hetzelfde adres), getest bij opslaan
  (`GET /api/system/status`, versie getoond), ontkoppelen, auditlog. `GET/PUT /api/admin/bazarr`,
  `POST /api/admin/bazarr/test` (Zod strikt). `BazarrService` (`services/bazarr.ts`), instelling `bazarr` in de
  serverinstellingen.
- **Ondertitel verbeteren** in het ondertitelmenu van de speler (website, telefoon; tv: tabblad "Verbeteren" na Online):
  opnieuw zoeken (taal uit de talen van Bazarr), gelijk zetten met het geluid (een ondertitel naast de video), vertalen
  (naar een andere taal dan die van de ondertitel; Google Translate via Bazarr, besluit eigenaar 9 dec). Een video
  vindt Vidalune in Bazarr via de Radarr-/Sonarr-id (`ArrService.findItem`), dus Radarr/Sonarr moeten gekoppeld zijn;
  anders verschijnt het menu niet. `GET/POST /api/media/:id/subtitles/improve` (ingelogd, toegang tot het bestand,
  Zod strikt, 10 per uur per account). Op de achtergrond: één taak per video, hooguit 2 tegelijk, tijdslimiet zoeken
  5 min, vertalen 15, gelijk zetten 30. Klaar: de server leest de ondertitels naast de video opnieuw
  (`scanner.refreshSubtitles`), vergeet bij gelijk zetten de bewaarde correctie, en geeft de nieuwe of gelijk gezette
  ondertitel mee (`result`, met een nieuw adres zodat hij opnieuw laadt); de speler kiest hem meteen.
- Bazarr-API uit het hoofd gebouwd (Bazarr 1.x: `X-API-KEY`, `/api/movies`, `/api/episodes`, `/api/system/languages`,
  `PATCH /api/movies|episodes/subtitles`, `PATCH /api/subtitles?action=sync|translate`); niet tegen een echte Bazarr
  getest (nagebootst). **Navragen: welke Bazarr-versie de eigenaar draait.** Op de eigen server te bevestigen.
- Tests: backend `bazarr.test.ts` (12), website `BazarrSettings.test.tsx`, `ImproveSubtitles.test.tsx`, app
  `improveSubtitles.test.ts`, `tvRemote.test.ts`. Backend 798, frontend 490, cloud 243, app 505 tests; typechecks, lint (0 fouten, 4 bekende waarschuwingen) en de website-build slagen.
- Versie 0.20.29 in alle `package.json`'s, `app/app.json` (versionCode 20029) en beide lockfiles. Server, website en
  app veranderen. README bijgewerkt.
- PR #218 aangemaakt 12 dec op verzoek van de eigenaar ("Maak de PR maar"); geen sessielink in de tekst. De eigenaar
  merget zelf.
  Gemerged 12 dec op verzoek van de eigenaar ("Merge het maar als alles groen is"; alle checks groen). Release niet
  gevolgd. Eigenaar draait **Bazarr 1.6.2** (zie 0.20.30).

## Versie 0.20.30 (Bazarr 1.6.2: wachten op de wachtrij van Bazarr)

- Eigenaar (12 dec): "Ik draai 1.6.2". De koppeling van 0.20.29 nagelopen tegen de broncode van Bazarr v1.6.2
  (`bazarr/api`). Adressen, velden en antwoorden kloppen, maar:
  - Sinds Bazarr 1.5 zetten zoeken, gelijk zetten en vertalen een taak in de wachtrij van Bazarr en antwoorden ze meteen
    met 204. Vidalune las de ondertitels dan al opnieuw voordat Bazarr iets geschreven had: "klaar" zonder nieuwe
    ondertitel. Nu vraagt Vidalune vóór de actie de wachtrij op (`GET /api/system/jobs`), zoekt daarna de nieuwe taak
    (op naam: "Searching subtitles", "Syncing <pad>", "Translating from"; of een gelijke die al wacht of loopt) en kijkt
    elke 3 s tot hij `completed` of `failed` is (`waitForBazarr` in `services/bazarr.ts`). Mislukt: "Bazarr kon het niet.
    In het logboek van Bazarr staat waarom." Een oudere Bazarr zonder wachtrij werkt zoals voorheen.
  - Gelijk zetten en vertalen lezen `forced`/`hi` alleen als "True"; Vidalune stuurde "true", dus een geforceerde of
    slechthorendenondertitel werd als gewone behandeld. Nu "True"/"False".
- Tests: `bazarr.test.ts` (wachten op de taak in de wachtrij, mislukte taak, sync-taak op pad; falen op de oude code).
- Versie 0.20.30 in alle `package.json`'s, `app/app.json` (versionCode 20030) en beide lockfiles. Alleen de server
  verandert. Nog niet tegen een echte Bazarr getest; op de eigen server te bevestigen.

## Versie 0.20.31 (Sonarr en Radarr inklapbaar, posters in de wachtrij, leeftijdskeuring, geen Docker-adres)

- Eigenaar (12 dec, screenshot van Beheer > Koppelingen): "Als je veel films en series hebt wordt de pagina integrations
  heel lang kan je het zo maken dat sonarr en radarr uitklapbaar maken"; "Maak het wel een smooth transition".
- `ArrSettings.tsx`: de lijst met titels (met het filter) staat standaard dicht onder de verbindingsstatus, met een knop
  "Titels tonen (N)" / "Titels verbergen" en een pijltje dat meedraait. Open- en dichtklappen vloeiend in 300 ms
  (`grid-template-rows` 0fr ↔ 1fr met vervagen; geen animatie bij "minder beweging"). Dicht = `inert`, dus niet met tab
  of schermlezer te bereiken. Adres, API-sleutel, Testen en Ontkoppelen blijven altijd zichtbaar. Bazarr heeft geen lijst.
  Alleen de website.
- Tests: `ArrSettings.test.tsx` (standaard dicht, openen, filteren, weer dicht). Frontend 491 tests, typecheck en lint
  slagen. Niet in een echte browser bekeken.
- **Meegenomen uit de planning** (eigenaar 12 dec: "doe maar 1, 2 en 4 er bij zodat we ook altijd iets extra toevoegen"):
  1. **Posters in de wachtrij van Optimalisatie** (website): elke regel toont de poster van de film of serie, of de still
     van een aflevering (`image`/`wide` in `/api/admin/optimizations`); zonder plaatje een leeg vlak.
  2. **Leeftijdskeuring** (website, telefoon en tv): `/api/movies/:id` en `/api/shows/:id` geven `minAge` en
     `certification` (sinds 0.20.21 opgeslagen, nog nergens getoond). Overal hetzelfde: "AL" of "12+" in de feitenregel,
     ongeacht het land waar de keuring vandaan komt; op de website omlijnd, met de keuring van TMDB ("US PG-13") bij
     muis-over. `AgeRating`/`ageLabel` (`DetailHero.tsx`), app `ageLabel` (`lib/tvDetail.ts`).
  3. **Docker-adres niet meer als thuisadres** (server): `localEndpoints` (`services/cloud.ts`) slaat kaarten van
     containers, VM's en VPN's over (`isVirtualInterface`), en meldt in een Docker-bridge niets (dat zijn de eigen
     adressen van de container, 172.18.x, die geen ander apparaat bereikt). Thuis speelt de app dan via de thuisnaam
     (0.20.18) en probeert geen onbereikbaar adres meer.
- Tests: backend (`optimization.test.ts` plaatje, `ratings.test.ts` keuring in de pagina's, `cloud-link.test.ts`
  adressen; die laatste faalt op de oude code), website (`Optimization.test.tsx`, `AgeRating.test.tsx`), app
  (`tvDetail.test.ts`). Backend 801, frontend 494, app 506 tests; typechecks en lint slagen. Niet in een echte browser
  of op de tv bekeken.
- Versie 0.20.31 in alle `package.json`'s, `app/app.json` (versionCode 20031) en beide lockfiles. Server, website en app
  veranderen, dus de release bouwt de APK en het `.aab`. Na de release: server, accountservice (website) en app bijwerken.
- PR #220 aangemaakt 12 dec op verzoek van de eigenaar ("Maak maar de PR"); geen sessielink in de tekst. De eigenaar
  merget zelf.

## Versie 0.20.32 (kijkgeschiedenis uit Plex of Jellyfin overnemen; onleesbare aflevering)

- Eigenaar (12 dec): "Ik wil dat mensen die van plex of jellyfin overstappen naar vidalune hun watched serie/films niet
  kwijt raken"; na het voorstel "Ja, bouw het" (Plex en Jellyfin bij naam alleen hier; geen kijklijst/favorieten).
- **Server** (`services/history-import.ts`, `routes/history-import.ts`, alleen beheerder, Zod strikt):
  `POST /api/admin/history-import/users` (gebruikers van de bron en de accounts/profielen van Vidalune) en
  `POST /api/admin/history-import` (`pairs` bron-gebruiker → account/profiel, `apply` false = voorbeeld). Plex met het
  token van de eigenaar (`X-Plex-Token` in de kop): de eigenaar zelf met gezien en hervatpunt uit de bibliotheek, andere
  gebruikers alleen gezien uit `/status/sessions/history/all` (Plex geeft hun hervatpunt niet). Jellyfin met een
  API-sleutel (`Authorization: MediaBrowser Token=…`): gezien en hervatpunt per gebruiker. Koppelen via TMDB/IMDb/TVDB
  (`plexGuidIds`, ook oude agents; `jellyfinIds`), afleveringen op seizoen- en afleveringsnummer. Nooit iets ongedaan:
  gezien blijft gezien, een nieuwer hervatpunt hier wint; twee keer importeren kan geen kwaad. Antwoorden van de bron
  10 minuten in het geheugen (sleutel is een hash; voorbeeld en importeren lezen de bron één keer). Het token wordt
  nooit bewaard, gelogd of teruggegeven. Auditlog `history.imported`.
- **Website** (Beheer > Koppelingen > "Kijkgeschiedenis overnemen", `HistoryImport.tsx`) en **app** (telefoon,
  Beheer > Koppelingen, `HistoryPanel`): bron, adres, token, gebruikers zoeken, per gebruiker een account/profiel
  (voorstel op naam, of Overslaan), Voorbeeld en dan Importeren, met aantallen en de titels die hier niet staan.
- **Extra uit de planning**: een aflevering met een onleesbaar bestand (leeg of beschadigd) zegt dat in plaats van
  Afspelen (server `unreadable` in de seizoenslijst; website, telefoon en tv; op de tv opent OK een melding).
- Tests: backend `history-import.test.ts` (8, nagebootste Plex en Jellyfin; token nooit in adres of antwoord),
  `series.test.ts`, website `HistoryImport.test.tsx` en `ShowDetail.test.tsx`, app `historyImport.test.ts` en
  `episodeOpen.test.ts`. Backend 810, frontend 498, cloud 243, app 511 tests; typechecks, lint (0 fouten, 4 bekende
  waarschuwingen) en de website-build slagen. Niet tegen een echte Plex of Jellyfin getest: op de eigen server te
  bevestigen.
- Versie 0.20.32 in alle `package.json`'s, `app/app.json` (versionCode 20032) en beide lockfiles. Server, website en
  app veranderen. README bijgewerkt. Release `v0.20.31` was compleet.

## Versie 0.20.33 (geen onterechte fout bij verwijderen; bestandsnaam in de melding, afbeelding bij delen, Genres-menu)

- Eigenaar (12 dec, screenshot van de tv-app: "0 file(s) deleted; 1 could not be deleted: Could not delete the file:
  ENOENT", terwijl de film wel weg was). Oorzaak: Radarr/Sonarr verwijderen de bestanden zelf (`deleteFiles=true`);
  daarna probeerde Vidalune ze nog eens. Een bestand dat al weg was gaf "niet gevonden in de bibliotheekmap"
  (`resolveMediaPath` met `realpath` geeft null voor een ontbrekend bestand) of, als Radarr net tegelijk verwijderde,
  ENOENT. Nu telt `deleteFiles` (`services/cleanup.ts`) een bestand dat er niet meer is, in een bibliotheekmap die
  er wel is, als verwijderd; een ontbrekende bibliotheekmap (NAS niet gekoppeld) blijft een fout. `routes/titles.ts`
  gebruikt alleen nog `deleteFiles`. Tests: Radarr/Sonarr verwijderen zelf (falen op de oude code), ontbrekende map.
  Backend 813 tests, typecheck en lint slagen.
- **Meegenomen uit de planning** (eigenaar 12 dec: "Doe maar 1 tot en met 3"):
  1. **Bestandsnaam in de melding**: mislukt verwijderen toch, dan noemt de melding het bestand ("Heat.mkv: …")
     (`failureText` in `lib/deleteTitle.ts` op de website en `lib/adminItem.ts` in de app; telefoon en tv).
  2. **Afbeelding bij delen van vidalune.com**: `cloud/web/og.png` (1200 × 630, logo met paarse gloed en "Your media.
     Your server.") als `og:image`, en `twitter:card` `summary_large_image` (`layout` in `cloud/src/site.ts`).
  3. **Genres als uitklapmenu op Home (telefoon)**: de knop Genres klapt een menu uit met Films/Series en de genres uit
     de bibliotheek; een genre opent de genrepagina met dat genre gekozen (`genreHref`/`genreParam` in
     `lib/phoneHome.ts`, `GenresMenu` in `PhoneHome.tsx`), "Alle genres" de genrepagina.
- Versie 0.20.33 in alle `package.json`'s, `app/app.json` (versionCode 20033) en beide lockfiles. Server, website, app en
  accountservice veranderen. Na de release: server, accountservice en app bijwerken. Release `v0.20.32` was compleet.

## Versie 0.20.34 (bug-, opruim- en veiligheidsronde)

- Eigenaar (13 dec): "Kunnen we weer eventjes kijken naar een volledige bug, loze coding wat niet meer nodig is en wat
  veiligheid kan waarborgen"; na de bevindingen "Kan alles mee in de update?" (punten 1 tot 5 en extra a, b, c).
  Nagelopen met `knip`, `tsc --noUnusedLocals --noUnusedParameters`, `npm audit` en de routes sinds 0.19.101
  (profielen/pincode, Bazarr, kijkgeschiedenis, voorbeeldbeelden, meldingen, titel verwijderen): geen gat in de toegang.
- **Pakketten** (`npm audit fix`, geen major): server/website/accountservice ws 8.23.2, node-forge 1.4.4,
  react-router-dom 7.18.7, follow-redirects; app expo 57.0.34, expo-router, cross-spawn, ws, node-forge, terser. Over:
  glob/minimatch via `@fastify/static` (wacht op hen), esbuild (alleen ontwikkelen), in de app decode-uri-component en
  minimatch via Expo (vraagt een major upgrade).
- **Thuisadres alleen van wie ingelogd is** (`backend/src/app.ts`): de server leerde zijn thuisadres (0.20.18) uit de
  Host-kop van elk verzoek vanaf een privé-adres, ook zonder inloggen; elk apparaat in het netwerk kon de thuisnaam zo
  ergens anders heen laten wijzen. Nu alleen van een ingelogd verzoek (niet met een cast-token). Test faalt op de oude
  code. README bijgewerkt.
- **Bazarr volgt alleen een nieuwe taak** (`services/bazarr.ts`): bij zoeken pakte Vidalune een taak die al wachtte,
  ook van een andere video ("Searching subtitles" noemt geen pad), en meldde klaar of mislukt op basis daarvan. Nu
  alleen een taak die er voor de actie nog niet was; een wachtende gelijke taak alleen bij gelijk zetten (die noemt het
  pad). Zonder nieuwe taak wacht hij korter (hooguit 7 rondes). **Extra c**: afgeronde taken gaan na 10 minuten uit het
  geheugen (`prune`).
- **Extra a, spoelpunt** (`playback/remux.ts`, `routes/media.ts`): `/api/media/:id/keyframe` geeft nu ook `exact`.
  Kan FFmpeg het beginpunt niet vinden (time-out, trage NAS), dan het bewaarde keyframe ervoor (`storedKeyframes`,
  vooraf klaargezet, leest nooit zelf) als dat er is, anders het doel met `exact: false`. Een misgelezen punt wordt niet
  meer bewaard. Website en app ongewijzigd (gebruiken `start` zoals voorheen).
- **Extra b, schijfbelasting op het Dashboard** (website en app, Beheer): hoe druk de eigen schijven van de computer
  zijn, met lezen/schrijven per seconde (`services/disk-load.ts`, `/proc/diskstats`, alleen hele schijven; een NAS telt
  niet mee); `diskLoad` in `/api/admin/dashboard`, null op Windows. README bijgewerkt.
- **Opgeruimd**: website `profiles.kidsShort`; app 9 ongebruikte teksten (Engels en Nederlands) en de ongebruikte
  parameter van `genreHeaderFolded`.
- Tests: backend (thuisadres zonder inloggen, Bazarr: andere wachtende zoektaak, opruimen; `findLanding`, `keyframeAtOrBefore`,
  `disk-load`), website (schijfmeter op het Dashboard), app (`diskLoadMeter`); de nieuwe falen op de oude code waar
  dat kan. Backend 817, frontend 500, cloud 243, app 514 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen)
  slagen. Op de eigen server te bevestigen: schijfmeter en Bazarr zoeken.
- Versie 0.20.34 in alle `package.json`'s, `app/app.json` (versionCode 20034) en beide lockfiles. Server, website en app
  veranderen. PR #223. 13 dec: main (0.20.33, PR #222, release compleet) erin gehaald; alleen de versienummers botsten, die staan op 0.20.34.

## Versie 0.20.35 (schijfregel in de app; filters van slimme collecties, profiel per aanvraag, aanvragen per uur)

- 0.20.34: PR #223 gemerged 13 dec op verzoek van de eigenaar ("Doe jij maar mergen en alles"; alle checks groen);
  release `v0.20.34` compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`).
- Eigenaar (13 dec, screenshot van Beheer in de app): "De tekst van de disk is in de app niet helemaal goed": "Disks (this
  computer)" liep vast tegen "0% · read 3.2 KB/s · write 32 KB/s" en buiten de kaart. Na het voorstel "Doe alles maar".
- **Schijfregel** (app en website): rechts alleen het percentage (zoals Processor), lezen/schrijven per seconde op een
  eigen regel onder de balk; het label krimpt met "…" (`Meter` met `note` in `admin.tsx` en `Dashboard.tsx`,
  `diskLoadMeter` geeft `percent`, `read`, `write`).
- **Filters van een bewaarde slimme collectie wijzigen** (website en app, alleen beheerder): `PUT
  /api/collections/smart/:id` (Zod strikt, 404 voor een gewone collectie, auditlog `collection.updated`). Website:
  vanaf Collecties opent een eigen slimme collectie Bladeren met `smart=<id>`; daar "Collectie bijwerken" of "Opslaan als
  nieuwe" (`SaveSmartCollection`). App: Beheer > Collecties, filters op de pagina van de collectie (`SmartRules`,
  `draftFrom`).
- **Profiel en map per aanvraag** (website en app, alleen bij Vidalune → Radarr/Sonarr): bij goedkeuren kan een beheerder
  een ander kwaliteitsprofiel of andere map kiezen (`POST …/approve` met `qualityProfileId`/`rootFolder`, gecontroleerd
  tegen wat Radarr/Sonarr hebben; `checkChoice`, `send(row, choice)`); de opgeslagen keuze blijft de standaard. Website
  knop met schuifjes naast Goedkeuren (`ApproveWith.tsx`), app "Goedkeuren met…".
- **Aanvragen per uur per gebruiker** (website en app, Beheer > Gebruikers): standaard 20, te kiezen 1/5/10/50/100 of
  geen limiet (`users.request_limit`, migratie `0040_request_limit`, Zod in `/api/users`, auditlog). Telt per account
  (profielen samen). Daarbij gevonden: de teller las per profiel maar schreef per account; nu beide per account.
- Tests: backend (slimme collectie wijzigen, profiel/map bij goedkeuren, limiet per gebruiker), website
  (`SmartEdit.test.tsx`, `Requests.test.tsx`, `Users.test.tsx`, `Dashboard.test.tsx`), app (`admin.test.ts`,
  `adminCollections.test.ts`). Backend 823, frontend 507, cloud 243, app 520 tests; typechecks en lint slagen. De
  schermen van de app op de telefoon te bekijken; profiel/map met een echte Radarr/Sonarr te bevestigen.
- Versie 0.20.35 in alle `package.json`'s, `app/app.json` (versionCode 20035) en beide lockfiles. Server, website en app
  veranderen. README bijgewerkt.

## Versie 0.20.36 (afleveringen die nog niet binnen zijn; Chromecast thuis via het eigen netwerk)

- 0.20.35: PR #224 gemerged (13 dec).
- Eigenaar (13 dec): bij een serie ook de afleveringen tonen die nog niet op de server staan, vooral de volgende met
  zijn datum; voorbeeld (screenshot van een andere dienst) "maar dan in Vidalune style"; na het voorbeeld
  (`mockups/komende-afleveringen.png` in de projectbestanden): "Ja doe dit maar, maak het ook zo op de chromecast en
  app dan is de horizontale lijst weg, en neem dan direct de chromecast adres thuis mee en iets wat jij denkt wat goed
  hierbij past" (gekozen: Sonarr-status per ontbrekende aflevering).
- **Server**: tabel `upcoming_episodes` (migratie `0041_upcoming_episodes`): per seizoen de afleveringen van TMDB
  zonder bestand hier (titel, beschrijving, datum, still, vertalingen), bijgewerkt met de metadata. Ook aangekondigde
  seizoenen zonder iets hier: het seizoen van `next_episode_to_air` en een nieuwer `last_episode_to_air`
  (`announcedSeasons`). Los van `episodes`, dus aantallen, Verder kijken, opschonen en scanner veranderen niet; staat
  het bestand er, dan valt de aflevering vanzelf weg (`upcomingOf`). Serie: `nextEpisode`, per seizoen
  `missingCount`/`totalCount`, aangekondigd seizoen met `id: null`; seizoen: `upcoming`.
  `GET /api/shows/:id/seasons/:n/fetching` (ingelogd, toegang tot de serie, Zod): per ontbrekende aflevering
  ophalen (met voortgang), Sonarr zoekt, of niet gevolgd (`ArrService.episodeStates`, 15 s bewaard); zonder Sonarr
  of bij een fout een lege lijst.
- **Website, telefoon en tv** gelijk: onder de afleveringen "Nog niet op de server": lichter, still grijs of "Nog geen
  beeld", datum ("do 17 dec"), "Over 4 dagen"/"3 dagen geleden uitgezonden", rechts de Sonarr-status; niets te
  spelen of te markeren. Seizoen: "11 afleveringen · 8 op de server" met "Deels beschikbaar"; aangekondigd seizoen
  als eigen tab ("Vanaf 5 jan"). Onder de feiten "Volgende aflevering: S02E07 · Titel" met de dag. Teksten in
  `lib/airing.ts` (zelfde bestand in `frontend/` en `app/`). **Tv**: de horizontale rij afleveringen is weg; de
  afleveringen staan onder elkaar (`TvEpisodeList`), → naar de ronde knop gezien/niet gezien per aflevering (vervangt
  de knop onder de rij); de ontbrekende krijgen ook de focus zodat je ze met de pijltjes leest. `startEpisode` weg.
- **Chromecast thuis via de thuisnaam** (los eindje van 0.20.18): `/api/cast/session` geeft `homeUrl` als er vanaf
  thuis gecast wordt; website en app geven `home: { from, to }` mee in de customData. De tv-speler
  (`cloud/web/cast/home.js`) vraagt eerst (hooguit 2,5 s, 10 minuten onthouden) of de thuisnaam antwoordt en zet dan
  alle adressen van de titel om; anders blijft het publieke adres. Via Cast Connect (Vidalune-app op de tv) koos de
  app al zelf de thuisnaam.
- Tests: backend `upcoming.test.ts` (8) en `cast.test.ts` (thuisnaam), website `airing.test.ts`,
  `ShowDetail.test.tsx`, `cast.test.ts`, app `airing.test.ts`, `episodeList.test.ts`, `cast.test.ts`, cloud
  `cast-player.test.ts`. Backend 832, frontend 516, cloud 248, app 533 tests; typechecks, lint (0 fouten, 4 bekende
  waarschuwingen) en de Android-bundel slagen. Op echte apparaten te bekijken: de lijst op telefoon en tv, en casten
  thuis (speelt via de thuisnaam; met internet uit blijft hij spelen).
- Versie 0.20.36 in alle `package.json`'s, `app/app.json` (versionCode 20036) en beide lockfiles. Server, website, app
  en accountservice (tv-speler) veranderen. Na de release: accountservice, server en app bijwerken.
- PR #225 gemerged 13 dec op verzoek van de eigenaar (alle checks groen).

## Versie 0.20.37 (muziek, stap 1: server en website)

- Eigenaar (13 dec): "Hoeveel zou er moeten worden toegevoegd [...] om vidalune ook als muziek speler te kunnen
  gebruiken?"; daarna een plan met voorbeelden (Claude Doc "Plan: muziek in Vidalune", voorbeelden in de
  projectbestanden `mockups/muziek/`): vijf versies (1 server en website; 2 app met afspelen op de achtergrond en het
  vergrendelscherm; 3 afspeellijsten en MusicBrainz via vidalune.com; 4 tv en Chromecast; 5 Lidarr). Daarna "Ja maak het
  maar, hou het eerst lokaal voordat we dit gaan pushen want ik moet eerst Lidarr opzetten en dat doe ik morgen".
  **Niet pushen en geen PR tot de eigenaar het zegt.**
- **Server**: bibliotheeksoort `music` (Beheer > Bibliotheken, website en app). Tabellen `music_artists`,
  `music_albums`, `music_tracks`, `music_favorites`, `music_plays` (migratie `0042_music`). `MusicScanner`
  (`services/music-scanner.ts`) leest per bestand de tags met FFprobe (`services/music-tags.ts`; zonder tags de
  bestandsnaam en mappen), groepeert op albumartiest (verzamelalbum bij de tag of "Various Artists"), hoes naast de
  nummers of in het bestand; een lege map houdt de nummers tot de beheerder bevestigt (zoals bij video), een bestand
  dat niet te lezen is staat als niet afspeelbaar. Mapbewaker reageert op audio en hoezen.
- **API** (`routes/music.ts`, ingelogd, Zod strikt, alleen bibliotheken waar de kijker bij kan; kinderprofiel ziet
  geen muziek): overzicht, albums (zoeken, sorteren, favorieten), album, hoes, artiesten, artiest (meest geluisterd,
  albums, "ook te horen op"), nummers, `playback`, `stream` (direct met Range, anders live naar AAC 256k), luisterbeurt
  (na 30 s of de helft) en favorieten per profiel. Muziek gaat net als video alleen via het directe adres: een
  afspeeltoken voor één nummer (`trackId` in de JWT, `castPath`), en de relay weigert de stream (409).
  `directEndpoints`/`makeRemoteGate` (`services/direct-endpoints.ts`) gedeeld met video.
- **Website**: tab Muziek in het menu (alleen als er muziek is): overzicht (laatst geluisterd, nieuw toegevoegd),
  Albums (sorteren), Artiesten, Nummers, Favorieten, zoeken over alle drie; album- en artiestpagina. Speler onderaan elke
  pagina (`MusicPlayerProvider` in `lib/music-player.tsx`, `MusicBar`): pauze, vorige/volgende, tijdlijn,
  willekeurig, herhalen (alles/één), volume (onthouden), wachtrij (hierna afspelen, toevoegen, springen, weghalen),
  mediatoetsen en vergrendelscherm via de browser (Media Session); een film of aflevering pauzeert de muziek.
- App: alleen Beheer > Bibliotheken kent de soort Muziek; luisteren in de app is stap 2.
- Tests: backend `music.test.ts` (14, echte FFmpeg-bestanden), cloud (relay weigert de stream), website
  `lib/music.test.ts` en `pages/Music.test.tsx`. Backend volledig groen, frontend 533, cloud 248, app 533 tests;
  typechecks, lint (0 fouten, 4 bekende waarschuwingen) en de build slagen.
- Versie 0.20.37 in alle `package.json`'s, `app/app.json` (versionCode 20037) en beide lockfiles. README: sectie Music.
- Op de eigen server te bevestigen: scannen van de echte muziekmap, hoezen, afspelen buitenshuis via het directe adres.

## Versie 0.20.38 (betalen aan/uit; tot dan voor altijd gratis)

- 0.20.37: PR #226 gemerged.
- Eigenaar (14 dec): op vidalune.com staan prijzen maar betalen kan nog niet. Wens: een schakelaar. Uit (nu): wie zich
  aanmeldt krijgt meteen het hoogste abonnement (Toegang op afstand), gratis en voor altijd. Aan (later, met een
  betaalmethode): nieuwe accounts moeten betalen; wie zich eerder aanmeldde houdt het gratis. Besluit eigenaar (14 dec):
  de accounts van vóór deze versie krijgen het ook ("Ook voor altijd gratis").
- Accountservice (`cloud/src/billing.ts`): instelling `billing` (`{ paying }`, standaard uit) in `service_settings`.
  Nieuwe soort toegang `founder` ("Voor altijd gratis"): een grant `remote` zonder einddatum. Aanmelden (`POST
  /api/account`) geeft die zolang betalen uit staat, behalve aan een account dat al toegang heeft (door de CEO gegeven).
  Eenmalig bij de eerste start van deze versie: elk bestaand account (met wachtwoord, niet geblokkeerd) zonder lopende
  toegang wordt founder; daarna nooit meer vanzelf. Aanzetten raakt bestaande founders niet. `GET/PUT /api/ceo/billing`
  (alleen CEO, Zod strikt, `ceo_events` `billing.on`/`billing.off`). Een founder-grant kan de CEO zoals elke toegang
  wijzigen of intrekken.
- Control Center: pagina **Betalen** onder Algemeen (status, aantal founders, schakelaar; aanzetten vraagt eerst
  bevestiging), soort "Voor altijd gratis" in de filters, lijsten en grafieken.
- vidalune.com: bij de abonnementen op de voorpagina de melding dat een nieuw account nu Toegang op afstand gratis en voor
  altijd krijgt (alleen zolang betalen uit staat). Extra: de accountpagina zegt "Toegang op afstand: actief, gratis en
  voor altijd" voor een founder (`founder` in `/api/account`). README bijgewerkt.
- Tests: `cloud/test/billing.test.ts` (nieuw account founder, aanzetten: nieuwe accounts niets en founders houden het,
  ook na een herstart, weer uit, alleen CEO, bestaande accounts eenmalig, voorpagina). Tests die over betalende accounts
  gaan zetten betalen eerst aan (`test/paying.ts`). Cloud 253 tests; typechecks en lint (0 fouten, 4 bekende
  waarschuwingen) slagen.
- Versie 0.20.38 in alle `package.json`'s, `app/app.json` (versionCode 20038) en beide lockfiles. Alleen de
  accountservice verandert. Na de release: de accountservice bijwerken.

## Versie 0.20.39 (geen emoji of tekensymbolen als icoon)

- 0.20.38: PR #227 gemerged (14 dec).
- Eigenaar (14 dec, screenshot van de knoppen rechtsonder in het voorbeeld van de muziekspeler: lijst, tv en luidspreker als
  emoji): "we gaan nooit emoji's gebruiken want dat staat niet mooi". De gebouwde muziekbalk (0.20.37) gebruikte al
  lucide-iconen; de emoji zaten in het voorbeeldplaatje (`mockups/muziek/`). De rest van de code nagelopen op emoji en
  tekensymbolen die als icoon dienden, en vervangen:
  - App (telefoon en tv, Feather): vinkje op posters die op de server staan, in het seizoenenvenster en bij Opschonen;
    ster bij de waardering (film, aanvraagpagina, tv-startscherm, in de kleur van de website; `FactParts` in `ui.tsx`,
    `TvDetail` neemt ook een lijst feiten); vinkje bij een geziene aflevering op de tv; pijltjes bij "Alle genres" en in
    de mapkiezer van Bibliotheken; link-icoon bij social media op de persoonspagina; de stand van Stemmen in het
    tv-audiomenu krijgt het vinkje van het menu zelf (`checked` in `TvPlayer`) in plaats van een tekst-vinkje.
  - Tv-speler op de Chromecast: vinkje in het menu en de toetsuitleg (pijltjes, Terug) als SVG.
  - Control Center: vorige/volgende pagina als iconen, met een label voor schermlezers.
  - Test `frontend/src/lib/noEmoji.test.ts` zoekt in website, app en vidalune.com (zonder commentaar) naar emoji en deze
    tekens; faalt op de oude code (20 plekken).
- Versie 0.20.39 in alle `package.json`'s, `app/app.json` (versionCode 20039) en beide lockfiles. App en accountservice
  (tv-speler, Control Center) veranderen.

## Versie 0.20.40 (muziek, stap 2: de app op de telefoon)

- 0.20.38 (PR #227) en 0.20.39 (PR #228) gemerged 14 dec. Eigenaar (14 dec): "Oke alles is gemerged ga verder met de
  muziekplan". Stap 2 uit het muziekplan: luisteren in de app op telefoon en tablet. Tv en Chromecast zijn stap 4.
- **Afspelen**: `expo-audio` 57.0.5 (plugin met afspelen op de achtergrond, geen microfoon). Eén speler voor de hele app
  (`MusicPlayerProvider` in `components/MusicPlayer.tsx`): wachtrij, willekeurig, herhalen (alles/één), vorige (na 3 s
  opnieuw beginnen), volgende vanzelf aan het einde, luisterbeurt na 30 s of de helft (`countsAsPlayed`). Speelt door op
  de achtergrond en met het scherm op slot; vergrendelscherm en melding met hoes, titel, artiest, afspelen/pauze en
  spoelen (Android heeft daar geen vorige/volgende; die zitten in de app). Een film of aflevering die start pauzeert de
  muziek. Ander account, profiel of server: de muziek stopt.
- **Alleen via het directe adres**, net als video: `trackSource` (`lib/music.ts`) probeert de directe adressen met het
  afspeeltoken van het nummer; geen direct adres bereikbaar: melding in plaats van via vidalune.com.
- **Hoes op het vergrendelscherm**: het afspeeltoken van een nummer opent nu ook de hoes van zijn eigen album
  (`castPath` → `albumId`, controle in `app.ts`), zodat Android hem zonder inloggen kan laden; een ander album niet.
- **Schermen** (`app/music/…`): knop Muziek op Home naast Genres (alleen als er muziek is); overzicht, albums (sorteren),
  artiesten, nummers, favorieten en zoeken; album- en artiestpagina; balk boven de tabbladen (`MusicMiniBar`); grote
  speler (`music/player.tsx`) met hoes of wachtrij (springen, weghalen, stoppen), tijdlijn en knoppen.
- **Extra's**: hartje voor het nummer in de grote speler; "Hierna afspelen" en "Aan wachtrij toevoegen" voor een heel
  album (menu op de albumpagina) en per nummer (lang drukken of de puntjes).
- Tests: backend `music.test.ts` (hoes met het token van het nummer, ander album niet; faalt op de oude code), app
  `music.test.ts` (wachtrij, bron en directe adressen, luisterbeurt, vorige, adressen van de API, raster, schijven) en
  `phoneHome.test.ts` (knop Muziek). Typechecks, lint en de Android-export slagen; `expo prebuild` geeft de
  afspeeldienst zonder microfoonrecht. Op de telefoon te bekijken: achtergrond, vergrendelscherm, wisselen naar een film.
- Versie 0.20.40 in alle `package.json`'s, `app/app.json` (versionCode 20040) en beide lockfiles. App en server
  veranderen, dus de release bouwt de APK en het `.aab`. README bijgewerkt.
- **Koppelingen voor muziek** (eigenaar 14 dec: "Voeg ook maar toe voor de connectie zodat mensen er direct profijt van
  hebben"; meegenomen in 0.20.40, PR #229 nog open). Besluiten eigenaar: MusicBrainz stelt de beheerder zelf in (niets
  via vidalune.com), Lidarr is een eigen keuze van de beheerder; muziek aanvragen kan alleen met Lidarr, luisteren zonder.
  - **MusicBrainz** (`services/musicbrainz.ts`, Beheer > Koppelingen, website en app): aan/uit, contact (e-mail of
    webadres, verplicht in de User-Agent), adres (standaard musicbrainz.org, eigen spiegel mag), hoezen ophalen.
    Hooguit één vraag per seconde, op de achtergrond na elke scan; vult genres, jaar en MBID's aan (MBID uit de tags
    gaat voor), en optioneel een hoes uit de Cover Art Archive (`music_albums.fetched_cover`) als er geen is.
  - **Lidarr** (`services/lidarr.ts`): adres, sleutel, testen, ontkoppelen, kwaliteitsprofiel, metadataprofiel en map.
    **Aanvragen** (`services/music-requests.ts`, tabel `music_requests`, migratie `0043_music_connections`): zoeken via
    Lidarr, aanvragen (zelfde recht als films/series, geen kinderprofiel), beheerder keurt goed of wijst af met reden
    (beheerder en "meteen goedkeuren" gaan direct), daarna album en artiest in Lidarr met zoeken, voortgang uit de
    wachtrij, beschikbaar zodra het album hier gescand is (via MBID). Hoezen van zoekresultaten via de server
    (`/api/music/requests/cover`, alleen coverartarchive.org/archive.org/imagecache.lidarr.audio, alleen https, plaatje
    tot 3 MB), want de CSP staat geen vreemde plaatjes toe. Website: tab Aanvragen onder Muziek; app: knop Aanvragen
    op het muziekscherm (`music/requests.tsx`). Tv niet (geen Beheer, muziek op de tv is stap 4).
  - Tests: backend `music-connections.test.ts`, website `MusicRequests.test.tsx`, `MusicConnections.test.tsx`,
    `lib/musicRequests.test.ts`, app `lib/musicRequests.test.ts`. Backend 858, frontend 545, app 555 tests; typechecks
    en lint (0 fouten, 4 bekende waarschuwingen) slagen. **Niet tegen een echte Lidarr of MusicBrainz getest**
    (nagebootst); op de eigen server te bevestigen.

## Versie 0.20.41 (releasebuilds tegelijk)

- 0.20.40: PR #229 gemerged 14 dec op verzoek van de eigenaar (alle checks groen). Release `v0.20.40` liep nog toen 0.20.41
  gebouwd werd (Windows bezig).
- Eigenaar (14 dec): "zouden de app build, windows installer en debian package niet tegelijkertijd kunnen draaien want dat
  is toch apart van elkaar". Klopt: ze hebben elkaar niet nodig, alleen de release (en de tag van de Docker-workflow).
  Ze liepen na elkaar omdat ze aan elkaar hingen met `workflow_run` (Docker, Debian, Android, Windows), en `windows.yml`
  startte daarna de accountservice-image omdat GitHub hooguit drie workflows na elkaar zo start. Duur op 14 dec: Docker
  ~5 min, Debian ~7, Android ~15-20, Windows ~5, accountservice ~3, samen ~40 min.
- Nu: `release.yml` (na een geslaagde Docker-workflow) maakt eerst de release (`prepare`, zodat de drie niet tegelijk
  een release proberen te maken), start dan `deb.yml`, `android.yml` en `windows.yml` tegelijk (`workflow_call`,
  `secrets: inherit`), daarna `check` en `site` (accountservice-image, ook als er een build mislukte). Verwacht ~28 min.
  Kost evenveel buildminuten (zelfde werk, alleen tegelijk). De drie losse workflows zijn nog met de hand te starten.
  Een push naar main zonder nieuwe versie bouwt ze niet meer (scheelt minuten; CI test de server en app toch).
  Een mislukte Debian-build houdt de app niet meer tegen.
- Extra's uit de planning:
  1. **Release compleet?** De job `check` kijkt of de release de APK, het `.aab`, beide `.deb`'s en `setup.exe` heeft,
     zet de lijst in de samenvatting van de run en wordt rood met wat er mist (was een controle met de hand na elke merge).
  2. **Releasetekst**: de release noemt alle downloads (`.github/release-notes.md`) in plaats van alleen de APK.
  3. De Android-workflow maakte de release zonder terugval als een andere build hem net tegelijk maakte; nu dezelfde
     terugval als Debian en Windows.
- Gecontroleerd met `actionlint` (geen fouten); de controle van `check` lokaal nagebootst. De echte keten is pas bij de
  release van 0.20.41 te zien. Alleen workflows en versienummers veranderen; de app niet, dus de APK en het `.aab` van
  0.20.40 gaan mee.
- Versie 0.20.41 in alle `package.json`'s, `app/app.json` (versionCode 20041) en beide lockfiles. README (CI) bijgewerkt.
- PR #230 gemerged (15 dec).

## Versie 0.20.42 (muziek aanvragen: hoezen en status op de knop)

- 0.20.40: PR #229 gemerged 14 dec op verzoek van de eigenaar ("merge het maar"; alle checks groen, release `v0.20.39`
  compleet). Release `v0.20.40` compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`). 0.20.41 is PR #230 (releasebuilds
  tegelijk, andere thread); deze versie komt daarna.
- Eigenaar (14 dec, screenshot van Muziek > Aanvragen met Ella Langley): singles zonder hoes, en bij Aanvragen de melding
  "This is already requested" terwijl de knop gewoon Aanvragen bleef.
  - **Hoezen**: Lidarr geeft de hoes van de Cover Art Archive vaak als `http://` (de server nam alleen https) of geeft
    bij singles helemaal geen plaatje. Nu wordt http van de bekende hosts https, en zonder plaatje de voorkant van de
    release group (`coverartarchive.org/release-group/<mbid>/front-250`, via de server; geen hoes daar: het lege vlak).
  - **Status op de knop**: na een fout (bv. een trage Lidarr, waardoor de aanvraag wel binnenkwam maar het antwoord
    niet) vroeg de pagina de zoekresultaten niet opnieuw op, dus bleef Aanvragen staan en gaf de tweede klik 409. Nu
    worden de resultaten na elke poging opnieuw opgehaald, en wordt de knop meteen de stand van de aanvraag. Ook wat
    Lidarr al heeft of zoekt (zonder aanvraag hier) staat op de plek van de knop: "Staat in Lidarr", "Lidarr haalt het
    op", "Lidarr zoekt ernaar" (`lidarr` in de zoekresultaten, `resultMark`). Een mislukte aanvraag geeft nu een
    foutmelding in plaats van "verstuurd". Website en app gelijk.
- Tests: backend (hoes via https en uit de archive, stand in Lidarr), website (knop wordt de stand, opnieuw zoeken na
  409, "Staat in Lidarr"), app en website `resultMark`/`markAsked`. Backend 859, frontend 548, app 556 tests;
  typechecks en lint slagen. Niet tegen een echte Lidarr getest; op de eigen server te bevestigen.
- Versie 0.20.42 in alle `package.json`'s, `app/app.json` (versionCode 20042) en beide lockfiles. Server, website en app
  veranderen.
- **Muziekspeler alleen bij Muziek** (eigenaar 14 dec, screenshot van Home met de balk onderaan: "Muziek speler blijft
  staan als je uit muziek gaat en dat moet niet"; meegenomen in 0.20.42, PR #231 nog open). De balk staat nu alleen op
  de muziekpagina's (`inMusicSection`); daarbuiten speelt de muziek door en toont de link Muziek in het menu een klein
  icoon (website). App: de balk staat niet meer boven de tabbladen, alleen op de muziekschermen; de knop Muziek op Home
  toont het icoon. Test `Music.test.tsx` (balk weg op Home, muziek speelt door, terug bij Muziek).
- **Daarna (0.20.44, was 0.20.43): muziekradio en meegroeien via Lidarr** (eigenaar 14 dec: allebei in één keer; "Opslag
  neemt het toch niet veel in"). Radio uit de eigen bibliotheek (Radio starten, vanzelf doorspelen), vergelijkbare
  artiesten via ListenBrainz (door de beheerder aan te zetten, rechtstreeks van de server), voorstellen en automatisch
  naar Lidarr met een ruime limiet per week. In aanbouw (lokaal), gepauzeerd op verzoek van de eigenaar (15 dec).

## Versie 0.20.43 (muziek zoeken ook buiten de server)

- Eigenaar (15 dec): "de search balk moet eigenlijk ook de muziek zoeken die nog niet op je server staat zodat het een
  geheel iets wordt". De zoekbalk bovenaan Muziek (website en app) zoekt nu ook via Lidarr: eerst wat in de
  bibliotheek staat (albums, artiesten, nummers, meteen), daaronder "Nog niet op de server" met de albums die Lidarr
  vindt, elk met de knop Aanvragen of waar het staat (aangevraagd, Lidarr haalt het op). Wat al op de server staat
  wordt daar weggelaten (`notOnServer`). Alleen met Lidarr gekoppeld en voor wie mag aanvragen; anders zoekt hij alleen
  in de bibliotheek en vraagt Lidarr niets. De lijst met knop is één onderdeel (`RequestResults`, website
  `components/music/MusicRequests.tsx`, app `components/RequestResults.tsx`), ook gebruikt door Muziek > Aanvragen.
  Server ongewijzigd. Tv heeft nog geen muziek.
- Tests: website `MusicRequests.test.tsx` (zoeken bovenaan vindt en vraagt aan, zonder Lidarr geen vraag aan Lidarr),
  `musicRequests.test.ts` (website en app). Frontend 552, app 557 tests; typechecks en lint (0 fouten, 4 bekende
  waarschuwingen) slagen.
- Versie 0.20.43 in alle `package.json`'s, `app/app.json` (versionCode 20043) en beide lockfiles. Website en app
  veranderen. 0.20.42 (PR #231) gemerged door de eigenaar (15 dec); release `v0.20.42` compleet (APK, `.aab`, beide
  `.deb`'s, `setup.exe`). Daarna gepusht als PR voor 0.20.43.

## Versie 0.20.44 (muziekradio, meegroeien via Lidarr, muziek die vloeiend aanvoelt)

- Eigenaar (14 dec): radio uit de eigen bibliotheek én meegroeien via Lidarr in één keer; 15 dec: de muziek moet zo vloeiend
  aanvoelen als een grote muziekdienst (eigen ontwerp, niets overnemen van logo, merk of uiterlijk); begonnen 16 dec 10:00 zoals
  afgesproken. Website en app gelijk.
- **Radio** (server): `POST /api/music/radio` (`kind` track/album/artist, `id`, `exclude`, `count`; ingelogd, Zod
  strikt, alleen bibliotheken waar de kijker bij kan): nummers van dezelfde artiest, vergelijkbare artiesten
  (ListenBrainz, als dat aanstaat), zelfde genre en tijd, nooit wat al in de wachtrij staat. Het overzicht geeft
  `radioArtists` (meest beluisterd). Migratie `0044_music_radio`.
- **Doorspelen**: "Blijf vergelijkbare muziek spelen" (standaard aan, onthouden per browser/toestel): raakt een wachtrij,
  album of radio bijna op, dan haalt de speler er nieuwe nummers bij (`wantsMore`, `appendRadio`).
- **ListenBrainz en nieuwe muziek** (Beheer > Koppelingen > ListenBrainz, website en app, alleen beheerder; vraagt
  rechtstreeks vanaf de server, niets via vidalune.com; alleen met Lidarr): uit, voorstellen of automatisch naar Lidarr,
  met een limiet per week. Voorstellen onder Muziek > Aanvragen > Nieuwe muziek (versturen of overslaan).
  `/api/admin/listenbrainz`, `/api/admin/music/discoveries` (lijst, `run`, `:id/send`, `:id/dismiss`; Zod, auditlog).
- **Vloeiend gevoel** (eigen ontwerp): overzicht met begroeting, tot 6 snelkeuzes en "Radio voor jou"; ronde knoppen op
  album- en artiestpagina (grote afspeelknop, willekeurig, radio, hartje); website: hoes in de balk opent een speler
  over het hele scherm met grote hoes en wachtrij, pagina's vooraf ophalen bij muis-over; app: volle speler met
  vervaagde hoes erachter, "Radio" in de kop, de schakelaar doorspelen bij de wachtrij, "Radio starten" bij een nummer.
- Tests (backend 874, frontend 560, cloud 253, app 564; typechecks en lint 0 fouten): backend `music-radio.test.ts`, website `Music.test.tsx`, `lib/music.test.ts`, `ListenBrainzSettings.test.tsx`,
  app `music.test.ts`, `musicRequests.test.ts`. Niet tegen een echte ListenBrainz of Lidarr getest; op de eigen server te
  bevestigen.
- Versie 0.20.44 in alle `package.json`'s, `app/app.json` (versionCode 20044) en beide lockfiles. Server, website en app
  veranderen. README bijgewerkt. Eigenaar (16 dec): "Zorg dat het in 1 pr terecht komt zodat het makkelijker is om te
  mergen": 0.20.43, 0.20.44 en 0.20.45 (HDR) staan samen in PR #232 en worden één release als 0.20.45.

## Versie 0.20.45 (HDR: tone mapping naar SDR bij omzetten)

- Eigenaar (15 dec): "We moeten ook HDR toevoegen voor de volgende update"; begonnen 16 dec om 10:00 zoals afgesproken.
  0.20.43 (muziekzoeken) en 0.20.44 (radio) zijn van de muziekthread; deze versie is 0.20.45.
- Wat er al was: HDR10/HLG/Dolby Vision herkennen bij de scan (`videoRange`), filter en slimme collectie HDR, "4K HDR" op
  de filmpagina van de website, waarschuwingen. HDR die een apparaat zelf speelt (direct of omgepakt) bleef al ongemoeid.
  Wat ontbrak: bij omzetten (H.264 8-bit) ging HDR zonder tone mapping, en bleef het als HDR gemarkeerd: flets beeld.
- **Tone mapping** (`toneMapFilter`/`toneMapped`/`encodeFor` in `playback/transcode.ts`): zscale naar lineair licht, BT.709,
  Hable, terug naar 8-bit BT.709; de bron (PQ of HLG) staat er met naam in. Uitvoer gemarkeerd als BT.709. Bij VAAPI vóór de
  upload, bij een lagere kwaliteit eerst verkleinen (minder werk). Geldt voor live omzetten (stream en HLS), kwaliteit omlaag
  en kopieën van de optimizer. `detectEncoders` test het (`toneMap` in de status); zonder zscale blijft het als voorheen.
  De speler zegt "HDR met tone mapping naar SDR" in plaats van de waarschuwing over flets beeld.
- Beheer > Afspelen (website en app) zegt of tone mapping op deze server werkt.
- Kopieën van HDR-films die nog als HDR gemarkeerd zijn (dus zonder tone mapping gemaakt) heten "Verouderd" zolang de server
  kan tone mappen; opnieuw maken in Beheer > Optimalisatie. Ze worden niet meer voor afspelen gekozen.
- App (telefoon en tv): "4K HDR" / "4K Dolby Vision" in de feitenregel van de filmpagina, zoals de website (`videoLabel`).
- Niet gedaan: Dolby Vision profiel 5 (geen HDR10-basislaag) goed omzetten (vraagt libplacebo, niet in FFmpeg 5.1);
  tone mapping op de grafische kaart (`tonemap_vaapi`, alleen Intel): nu op de processor, zwaar bij 4K.
- Tests: `backend/test/hdr.test.ts` (filters, volgorde, SDR ongemoeid, echte FFmpeg: HDR10-film naar Firefox geeft H.264
  BT.709; faalt op de oude code: bleef smpte2084/bt2020), `optimization.test.ts` (oude kopie verouderd), app `videoLabel`.
  Server 869, website 549, app 557 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen.
- Versie 0.20.45 in alle `package.json`'s, `app/app.json` (versionCode 20045) en beide lockfiles. Server, website en app
  veranderen. Samengevoegd in PR #232 met 0.20.43 en 0.20.44 (één release).
- Op echte hardware te bevestigen: een 4K HDR-film omzetten (hoe zwaar, kleuren), en een HDR-film op een lagere kwaliteit.

## Versie 0.20.46 (muziek zoeken ook via MusicBrainz)

- 0.20.45: PR #232 (0.20.43, 0.20.44 en 0.20.45 samen) gemerged 16 dec door de eigenaar. Release `v0.20.45` niet
  gevolgd.
- Eigenaar (16 dec): "we moeten een andere metadata source hebben voor muziek want Lidarr heeft niet alles"; keuze
  "MusicBrainz rechtstreeks" (beheerder stelt het zelf in, niets via vidalune.com). Lidarr zoekt via zijn eigen
  metadataserver, die achterloopt op MusicBrainz en releases zonder status "Official" overslaat.
- Server: zoeken naar muziek om aan te vragen (`/api/music/requests/search`, ook de zoekbalk van Muziek) vraagt Lidarr
  en MusicBrainz tegelijk (`MusicBrainzService.search`: release groups op titel of artiest, Lucene-tekens letterlijk
  (`literal`), 10 minuten bewaard zodat typen niet tegen de grens van één vraag per seconde loopt). Lidarr eerst, dan
  wat alleen MusicBrainz heeft (singles, EP's, nieuwe releases), elk album één keer. Lidarr plat: alleen MusicBrainz.
  Alleen als MusicBrainz aanstaat. Aanvragen neemt titel en artiest van Lidarr, anders van MusicBrainz (nooit van de
  browser).
- Kent Lidarr het album nog niet, dan blijft de aanvraag staan als "Wacht tot Lidarr het kent" (`waiting`; in de
  database `failed` met `LIDARR_UNKNOWN`) en stuurt `MusicRequestDesk.sweep` hem elke 6 uur opnieuw; staat hij intussen
  hier, dan beschikbaar. Website en app tonen die stand en melden het bij aanvragen. Teksten bij MusicBrainz in Beheer en
  "Niets gevonden" (niet meer "Lidarr vond niets").
- Tests: backend (`literal`, MusicBrainz-resultaten na die van Lidarr, één keer gevraagd, wachtende aanvraag pas na 6 uur
  opnieuw en dan naar Lidarr, alleen MusicBrainz als Lidarr plat is), website en app (`stillOpen`, `requestTone`).
  Backend 887, frontend 560, app 565 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen. Niet tegen
  een echte MusicBrainz of Lidarr getest. Let op: valt een single buiten het metadataprofiel van Lidarr, dan kan Lidarr
  hem nog steeds weigeren; dan het profiel in Lidarr ook singles/EP's laten toestaan.
- Eerst versie 0.20.46 in alle `package.json`'s, `app/app.json` (versionCode 20046) en beide lockfiles. Server, website en
  app veranderen. README bijgewerkt. Uitgebracht als 0.20.47 (zie hieronder).

## Versie 0.20.47 (volgend seizoen aanvragen terwijl het vorige nog binnenkomt; met 0.20.46 en de Sonarr-link)

- Eigenaar (16 dec): "Er staan 3 PR's open voeg ze allemaal samen zodat het in 1x gemerged kan worden". PR #233
  (0.20.46, muziek zoeken via MusicBrainz), #234 (volgend seizoen) en #235 (Sonarr-/Radarr-link) samengevoegd in PR #233
  en uitgebracht als één release, 0.20.47 (versionCode 20047). Een tag `v0.20.46` komt er niet; #234 en #235 gesloten.

- Eigenaar (16 dec): "als ik 1 seizoen heb aangevraagd en die is nog niet klaar maar wel de volgende seizoen aanvraag dat
  hij niet doorgaat, weet niet of dat aan sonarr ligt of aan vidalune". 0.20.45 (PR #232) gemerged, release `v0.20.45`
  compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`). 0.20.46 is PR #233 (muziek zoeken via MusicBrainz); deze versie
  komt daarna. Sonarr nagelopen (`addSeries`: bestaande serie, seizoen erbij gevolgd, `SeriesSearch`): in orde. Twee
  fouten in Vidalune gevonden, elk met een test die op de oude code faalt:
  1. **Via Seerr**: het aanvragen van een serie die (deels) op de server staat liet Seerr eerst de hele titel vergeten
     (`clearIfGone`, bedoeld voor een titel die van de server weg is), ook als het vorige seizoen nog binnenkwam. Seerr
     gooide daarmee de aanvraag van dat seizoen weg. Nu alleen als de titel nergens op de server staat
     (`routes/seerr.ts`).
  2. **Via Vidalune (Sonarr)**: een aanvraag die van Seerr overgenomen was zonder bekende seizoenen (Seerr had de
     aanvraag niet meer, of was even weg) gold voor elk seizoen, dus elk volgend seizoen gaf "Dit is al aangevraagd". Nu
     zegt een aanvraag alleen iets over de seizoenen die hij noemt (`record` in `services/requests.ts`), bewaart Vidalune
     bij een aanvraag via Seerr zelf welke seizoenen gevraagd zijn, en houdt het overnemen die als Seerr niets zegt.
- Tests: `seerr.test.ts` (Seerr houdt zijn record van een deels aanwezige serie), `requests-vidalune.test.ts` (volgend
  seizoen na overnemen). Niet tegen een echte Seerr of Sonarr getest; op de eigen server te bevestigen.
- Versie 0.20.47 in alle `package.json`'s, `app/app.json` (versionCode 20047) en beide lockfiles. Alleen de server
  verandert.

### Ook in 0.20.47: Sonarr- en Radarr-link in het ⋯-menu

- 0.20.43, 0.20.44 en 0.20.45 samen gemerged als PR #232. 0.20.46 (muziek zoeken via MusicBrainz) staat open als PR #233
  (andere thread); deze versie komt daarna.
- Eigenaar (16 dec): "Misschien een leuke feature voor beheerders onder de 3 puntjes de link naar de serie in sonarr zodat
  ze sneller bijvoorbeeld bij sonarr kunnen kijken".
- **Link in het ⋯-menu** (website en telefoon, alleen beheerders): "Openen in Sonarr" op een seriepagina en, als extra,
  "Openen in Radarr" op een filmpagina; opent de pagina van die titel in een nieuw tabblad (`/series/<titleSlug>` in
  Sonarr, `/movie/<titleSlug>` in Radarr). Alleen als de dienst gekoppeld is en de titel heeft (gezocht op TVDB-/TMDB-id
  in de lijst van de laatste minuut, `ArrService.pageOf`); anders geen regel. Server `GET /api/admin/arr/link/:type/:id`
  (alleen beheerder, Zod strikt; `url` null als de dienst niet gekoppeld is, de titel niet heeft of niet antwoordt).
  Op de tv niet (geen browser om hem in te openen).
- **Adres in de browser** (Beheer > Koppelingen, Sonarr en Radarr, website en app; optioneel): Vidalune bereikt
  Sonarr in Docker vaak via de containernaam (`http://sonarr:8989`), die een browser niet kent. Staat hier een adres,
  dan gebruiken de link en de knop "Dienst openen" dat; leeg = hetzelfde adres. Opslaan zonder het veld houdt het oude.
  `webUrl` in de instellingen, `safeConfig` en `PUT /api/admin/arr/:service` (zelfde controle als het gewone adres).
- Tests: backend `title-delete.test.ts` (link voor serie en film, browseradres, geen link zonder Sonarr/titel/antwoord,
  alleen beheerder, ongeldige invoer), `arr.test.ts`; website `AdminItemMenu.test.tsx`, `ArrSettings.test.tsx`; app
  `adminItem.test.ts` (`arrLinkRow`: niet op de tv, alleen http(s)), `adminSettings.test.ts`. Backend 888, frontend 564,
  app 570 tests; typechecks en lint (0 fouten, 4 bekende waarschuwingen) slagen. Niet tegen een echte Sonarr/Radarr
  getest (nagebootst); op de eigen server te bevestigen.
- Versie 0.20.47 in alle `package.json`'s, `app/app.json` (versionCode 20047) en beide lockfiles. Server, website en app
  veranderen. README bijgewerkt.

## Versie 0.20.48 (eigen hoes per artiest bij Radio voor jou)

- 0.20.47 (PR #233, met #234 en #235) gemerged 16 dec door de eigenaar. Release `v0.20.47`: de Ubuntu-test van het
  `.deb` faalde op een 404 van de pakketserver van Ubuntu (python3.12, niet onze code), dus ontbrak het `.deb` en faalde
  de accountservice-image; mislukte stappen opnieuw gestart, daarna compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`,
  accountservice-image).
- Eigenaar (16 dec, screenshot van "Radio voor jou"): "Voor elk ding staat dezelfde cover". Oorzaak: Drizzle schrijft
  een kolom in een `sql`-stuk zonder tabelnaam als de query maar één tabel heeft (`"id"`); in de subquery
  `select … from music_albums a where a.artist_id = "id"` werd dat het id van het album zelf. Elke artiest kreeg zo
  hetzelfde album als hoes, en het aantal albums en het filter "heeft albums" klopten ook niet. Geldt voor Radio voor
  jou en de lijst Artiesten (website en app). Nu staat er `music_artists.id` in die subqueries
  (`backend/src/routes/music.ts`).
- Test `music-radio.test.ts`: elke artiest de hoes en het aantal van zijn eigen albums, op het overzicht en bij
  Artiesten; faalt op de oude code.
- Versie 0.20.48 in alle `package.json`'s, `app/app.json` (versionCode 20048) en beide lockfiles. Alleen de server
  verandert.
- PR #236 gemerged 16 dec door de eigenaar. Release `v0.20.48` faalde twee keer op de Debian-test: Docker Hub weigerde
  de test-images ("authentication required", ook na opnieuw starten), en Ubuntu's beveiligingsbron gaf 404 op
  python3.12. Nu: test-images van de spiegel op Amazon ECR (`public.ecr.aws/docker/library/…`), en de Ubuntu-test
  valt bij zo'n 404 terug op de gewone bron. `deb.yml` kan met de hand (`release_tag`) de geteste pakketten aan een
  bestaande release hangen, alleen als de code buiten `.github` en het testscript gelijk is aan die tag. Zo aangevuld:
  release `v0.20.48` compleet (APK en `.aab` van 0.20.47, beide `.deb`'s, `setup.exe`), accountservice-image opnieuw
  gebouwd. Alleen workflow en test veranderd, dus geen nieuwe versie.

## Versie 0.20.49 (muziekbalk in de app vrij van de onderrand)

- Eigenaar (16 dec, screenshot van een albumpagina op de telefoon): "Onderaan is te dicht op te randen". De muziekbalk
  (`MusicMiniBar`, `app/src/components/Music.tsx`) hield alleen 8 punten afstand en lag over de gebaren-/knoppenbalk van
  Android. Nu komt de veilige zone van het toestel eronder (`useSafeAreaInsets().bottom`) plus 12 punten, en 12 punten
  opzij. Alleen de app; op de telefoon te bekijken.
- Samen met de Debian-test-fixes (ECR-images, terugval bij een Ubuntu-404, pakketten met de hand aanhangen) in PR #237.
- Versie 0.20.49 in alle `package.json`'s, `app/app.json` (versionCode 20049) en beide lockfiles. De app verandert, dus
  de release bouwt de APK en het `.aab`.

### Ook in 0.20.49: radio pas met genoeg luisterdata, Lidarr zoekt door tijdens het luisteren

- Eigenaar (17 dec): "ik wil dat de radio pas gemaakt wordt als er genoeg data is wat de persoon luistert en dat je dan
  bijvoorbeeld een specifieke genre komt met een radio of soortgelijke muziek, en de lidarr zoekt niet verder terwijl ik
  het wel goed ingesteld hebt". Keuze op de vraagkaart: **50 nummers van 8 verschillende artiesten** (laatste 90 dagen).
- **Radio voor jou** (website en app): pas als het profiel genoeg geluisterd heeft (`RADIO_MIN_PLAYS`/`RADIO_MIN_ARTISTS`
  in `routes/music.ts`, `radio` in `GET /api/music`); tot dan "Tot nu toe: N nummers, N artiesten". Daarna radio's per
  genre die het meest geluisterd worden (minstens 10 nummers in de bibliotheek, hooguit 6, hoes van het meest
  geluisterde album; `radioGenres`) en van de meest geluisterde artiesten (geen willekeurige opvulling meer).
  `POST /api/music/radio` kent `kind: 'genre'` (Zod, eerste nummer uit de 10 meest geluisterde van dat genre).
- **Lidarr zoekt niet verder**, oorzaken: de ronde liep alleen elke 6 uur (luisteren deed niets), artiesten zonder
  MusicBrainz-id in de tags telden niet mee, en één mislukte zoekvraag aan Lidarr stopte de hele ronde. Nu: na een
  luisterbeurt hooguit elke 30 minuten een ronde (`afterPlay`), het id van een artiest wordt in Lidarr opgezocht
  (`LidarrService.artistMbid`, alleen exact dezelfde naam, hooguit 5 per ronde, een week onthouden als niets gevonden),
  pas na 3 mislukte zoekvragen stoppen. Beheer (Muziek > Aanvragen > Nieuwe muziek, website en app) toont wat de laatste
  ronde deed en waarom er niets kwam (`lastRound`: niets geluisterd, 20 voorstellen wachten, weeklimiet, niets nieuws,
  Lidarr antwoordt niet).
- Tests: backend `music-radio.test.ts` (geen radio's te vroeg, genre-radio na genoeg luisteren en de endpoint, ronde na
  luisteren, id via Lidarr, reden in de laatste ronde), website `Music.test.tsx` en `musicRequests.test.ts`, app
  `music.test.ts` en `musicRequests.test.ts`. Backend 896, frontend 567, app 571 tests; typechecks en lint (0 fouten, 4
  bekende waarschuwingen) slagen. Niet tegen een echte Lidarr of ListenBrainz getest.

## Versie 0.20.50 (alle seizoenen van een serie, in volgorde)

- 0.20.49: PR #237 gemerged, zonder de commit met genres; die zit nu in 0.20.50. Eigenaar (17 dec): "Gooi alle
  PR's bij elkaar voor 1 merge straks": PR #238 (seizoenen) en de genres samen in één PR.
- Eigenaar (17 dec, screenshot van een serie met seizoen 1 op de server en seizoen 2 bezig met ophalen): "er staat nu
  seizoen 7 not here yet, maar die heb ik nooit aangevraagd"; daarna "Als hij dat laat zien wat er zijn dat is prima maar
  laat dan alle seizoenen zien niet 1 en dan niet op volgorde". Oorzaak: `announcedSeasons` (`services/metadata.ts`,
  0.20.36) nam naast het seizoen van de volgende aflevering ook het seizoen van de laatst uitgezonden aflevering mee als
  dat nieuwer was dan wat hier staat; bij een afgelopen serie met alleen seizoen 1 hier verscheen zo alleen seizoen 7.
- Nu: elk seizoen dat TMDB kent en niet op de server staat (specials niet), dus 2 tot en met 7 in volgorde, elk met
  "Nog niet op de server". Geeft TMDB geen seizoenslijst, dan de oude regel. Website, telefoon en tv volgen de server.
- Tests: `upcoming.test.ts` (afgelopen serie met seizoen 1 hier: seizoenen 1 tot 7; faalt op de oude code; regels van
  `announcedSeasons`). Backend 897 tests en typecheck slagen.
- Let op: een lange serie met weinig hier vraagt TMDB bij verversen nu om elk ontbrekend seizoen (via vidalune.com 10
  minuten bewaard).
- Versie 0.20.50 in alle `package.json`'s, `app/app.json` (versionCode 20050) en beide lockfiles. Server, website en app
  veranderen (genres).

### Ook in 0.20.50: genres voor muziek

- Eigenaar (17 dec): "Er moeten ook genres komen voor muziek". Website en app gelijk.
- Server: `GET /api/music/genres` (alle genres in de muziek waar het profiel bij kan, meeste albums eerst, met aantal
  albums en nummers en de hoes van het nieuwste album met hoes) en `GET /api/music/genres/:genre`; `/api/music/albums`
  kent `genre` (Zod). Een album heeft de genres van zijn eigen tag en van zijn nummers (`libraryGenres`, zelfde lezing
  als de radio: `genresOf`). Kinderprofiel ziet geen muziek, dus ook geen genres.
- Website: tab Genres onder Muziek (kaarten met hoes en naam), pagina `/music/genres/:genre` met albums en de radio van
  het genre (grote afspeelknop start die radio); de genres op een albumpagina zijn links. App: tab Genres, scherm
  `music/genre/[genre]` en genres als knoppen op het albumscherm.
- Tests: backend `music-radio.test.ts` (lijst, volgorde en aantallen, genre op elke schrijfwijze, albums per genre,
  controles), website `Music.test.tsx` (tab, pagina, radio, link op albumpagina) en `music.test.ts` (`genresIn`), app
  `music.test.ts` (aanroepen, `genresIn`). Frontend 569, app 572 tests; typechecks en lint (0 fouten, 4 bekende
  waarschuwingen) slagen.

## Versie 0.20.51 (welke seizoenen er staan in de melding)

- 0.20.50: PR #239 (met PR #238 en genres voor muziek) gemerged 17 dec door de eigenaar.
- Eigenaar (17 dec, screenshot van twee keer "The Good Doctor is here now"): "Misschien in de melding zetten welke
  seizoen beschikbaar is gekomen". De melding aan wie iets aanvroeg (0.20.27) noemt bij een serie nu de seizoenen
  van die aanvraag: "The Good Doctor seizoen 2 staat er nu", "… seizoen 2 en 3 staan er nu". Onbekende seizoenen
  of een film: de oude tekst. Server: kolom `user_notices.seasons` (migratie `0045_notice_seasons`), gevuld uit de
  aanvraag in `RequestDesk.settle`, `seasons` in `/api/notices`. Website (`NoticeBell`), telefoon en tv
  (`notices.tsx`, `noticeLines`, `seasonListText`). Oude meldingen houden de oude tekst.
- Tests: backend `requests-vidalune.test.ts` (seizoenen in de melding, in volgorde), website `NoticeBell.test.tsx`,
  app `notices.test.ts`. Typechecks slagen.
- Versie 0.20.51 in alle `package.json`'s, `app/app.json` (versionCode 20051) en beide lockfiles. Server, website en
  app veranderen.
- PR #240 op verzoek van de eigenaar (17 dec: "Doe alle PR's bij elkaar") samengevoegd in PR #241; één release als 0.20.52, een tag `v0.20.51` komt er niet.

## Versie 0.20.52 (fixes uit de audit)

- Eigenaar (17 dec): volledige audit van de repo (alleen lezen) in `AUDIT_REPORT.md`, voortgang in `AUDIT_PROGRESS.md`;
  daarna "Doe de fixes maar eerst" (middel en laag eerst, de rest van de audit daarna). 0.20.51 is PR #240 (andere thread).
- **Pakketten**: `npm audit` 0 in server/website/accountservice (`@fastify/static` 11, vite 8.4.4, override voor esbuild
  onder `@esbuild-kit`) en in de app (vitest 5, minimatch via override, eigen `decode-uri-component` in `app/vendor/`
  met dezelfde werking maar zonder de trage terugval; getest).
- **Wachtwoord wijzigen** (`/api/account/password`): fout huidig wachtwoord telt mee in de inloglimiet (per account en
  adres, en per account), daarna 429; auditlog `password.failed` (website en app tonen het).
- **Hoezen van muziek** (`/api/music/requests/cover`): doorverwijzingen alleen nog naar toegestane hosts (elke stap
  gecontroleerd, hooguit 5), en nooit meer dan 3 MB gelezen (`readCapped`). Ook bij MusicBrainz-hoezen en de plaatjescache
  (25 MB).
- **Plaatjescache**: hooguit 3000 nieuwe plaatjes per uur per account (`HourlyQuota`); wat al bewaard is telt niet.
- **Kinderprofiel** (besluit eigenaar 17 dec: "Pincode verplicht"): vanaf een kinderprofiel naar een profiel met minder
  grenzen (geen leeftijd of een hogere) alleen als dat profiel een pincode heeft; anders 403. `/api/profiles` geeft
  `needPin`; Account > Profielen (website en app) waarschuwt welke profielen nog een pincode nodig hebben.
- **Installatiecode**: de eerste installatie van buiten het thuisnetwerk vraagt de code uit het logboek of
  `setup-code.txt` in de datamap (`SetupCode`); thuis of op de server zelf niet. Limiet op raden; na de installatie weg.
- **Bibliotheekmappen**: niet in of om de datamap en de programmamap van Vidalune, en niet in systeemmappen (`/etc`,
  `/usr`, `/var/lib`, `C:\Windows`, …; `protectedFolders`). Een al bestaande bibliotheek op zo'n plek wordt niet
  aangepast.
- Tests: backend 909, frontend 572, cloud 253, app 578; typechecks, lint (0 fouten, 4 bekende waarschuwingen) en de
  build slagen.
- Versie 0.20.52 in alle `package.json`'s, `app/app.json` (versionCode 20052) en beide lockfiles. Server, website en app
  veranderen. README bijgewerkt (installatiecode, mappen).
- Tweede ronde van de audit (17 dec), ook in 0.20.52: migraties die een tabel opnieuw opbouwen wisten de rijen die
  ernaar verwijzen (Drizzle draait alles in één transactie, waar SQLite `foreign_keys=OFF` negeert; gezien met migratie
  0014 van de accountservice). Nu zetten beide migrators de controle uit vóór de migraties en weer aan erna, met een
  controle op losse rijen in het logboek; bestaande migraties ongewijzigd. Installatiecode ook als een proxy die niet in
  `TRUST_PROXY` staat het verzoek doorgeeft. Windows-icoon opent een update-link alleen naar vidalune.com via https.
  Docker-check op de PR faalde: `@fastify/static` 11 stond in de lockfile onder de workspaces in plaats van bovenaan
  (de images nemen alleen de bovenste `node_modules`); opnieuw geordend met `npm dedupe`. Server 912, accountservice 254,
  website 572, app 578 tests; lint 0 fouten.

## Versie 0.20.53 (muziek op de tv, besturen vanaf telefoon of pc, muziek casten)

- 0.20.52: PR #241 (met #240) gemerged door de eigenaar.
- Eigenaar (18 dec): muziek stap 4 uit het muziekplan (tv en Chromecast), "probeer ook een manier uit te zoeken zodat ik
  bijvoorbeeld mijn muziek kan besturen via mijn mobiel of pc"; daarna: zoals een grote muziekdienst, met een lijst van
  apparaten. Besluit eigenaar (18 dec): de naam van die dienst nooit noemen, nergens (code, tests, README, planning,
  commits, PR). Gekozen manier van besturen: via de eigen server, met een lijst van apparaten.
- **Lijst met apparaten** (server, `services/music-remote.ts`, `routes/music-remote.ts`): elk apparaat met Vidalune open
  (tabblad, telefoon, tablet, tv-app) meldt per profiel wat het speelt (`POST /api/music/remote/device`, `leave`) en
  wacht op wijzigingen of opdrachten (`GET /api/music/remote?device=&since=&wait=`, hooguit 20 s; de app 10 s omdat
  zijn verzoeken na 15 s opgeven). Opdrachten: `POST /api/music/remote/command` (pauze, verder, volgende, vorige,
  spoelen, willekeurig, herhalen, volume, stoppen, toevoegen aan de wachtrij, `give` en `take` om de wachtrij te
  verplaatsen, hooguit 500 nummers). Alles in het geheugen, apparaat weg na 60 s stilte, hooguit 20 apparaten en 20
  wachtende opdrachten. Ingelogd, Zod strikt; afspeel-/cast-tokens en kinderprofielen krijgen 403. Gedeelde logica
  `lib/musicRemote.ts` (zelfde bestand in `frontend/` en `app/`).
- **Website**: knop met luidspreker in de muziekbalk en de grote speler (`components/music/Devices.tsx`): "Deze
  browser" en de andere apparaten met wat ze spelen. Kiezen verplaatst de muziek of bestuurt dat apparaat; "Speelt op
  …" in de balk. Een browser die muziek krijgt maar nog niet mag spelen zegt "Klik om af te spelen".
- **App (telefoon en tablet)**: dezelfde lijst (`components/MusicDevices.tsx`) in de grote speler, "Speelt op …" in de
  balk; naam van het toestel via expo-device.
- **Tv**: tab Muziek in de bovenbalk zodra er muziek is (`(tabs)/tvmusic.tsx`, `/music` was al het scherm van de stack);
  tegels, rijen en knoppen van de muziekschermen met focus, gloed en rand (`FocusPressable`, `Lift`, `FocusRing`).
  "Nu aan het afspelen" volgens het voorbeeld (`components/TvMusicPlayer.tsx`): grote hoes met gloed links, rechts
  titel, artiest en album, tijdlijn, en op één rij willekeurig, vorige, afspelen/pauze, volgende, herhalen, Wachtrij en
  apparaten; "Volgende: …" eronder. Spoelen met de pijltjes kan daar niet (de knoppen hebben de focus); vanaf telefoon
  of pc wel.
- **Muziek casten**: in Chrome en in de app (telefoon/tablet) "Casten naar een Chromecast" in dezelfde lijst. De pagina
  of app houdt de wachtrij en geeft de tv één nummer tegelijk (`lib/musicCastMedia.ts`, zelfde bestand in beide;
  `lib/music-cast.ts` op de website), rechtstreeks van de server met het token van dat nummer; na het einde stuurt hij
  het volgende. De tv-speler (`cloud/web/cast/music.js`) toont dan een eigen muziekscherm (hoes, titel, artiest,
  voortgang, volgende) in plaats van de filmbalk. Een Google TV met de Vidalune-app (Cast Connect) opent de muziekspeler
  en vraagt het apparaat dat castte om zijn wachtrij (`castConnectRoute` met `kind: 'music'`); de server geeft daarvoor
  `serverId` mee in `/api/music/tracks/:id/playback`.
- Tests: backend `music-remote.test.ts` (8), website `musicRemote.test.ts`, `musicCastMedia.test.ts`,
  `Devices.test.tsx`, app `musicRemote.test.ts`, `musicCastMedia.test.ts`, `castConnect.test.ts`, cloud
  `cast-player.test.ts` (muziekscherm). Backend 921 (923 met PR #243), frontend 593, cloud 256, app 594 tests; typechecks en lint (0 fouten, 4 bekende
  waarschuwingen) slagen. Niet op een echte tv, Chromecast of tweede apparaat getest: op website, telefoon en tv te
  bekijken (muziek verplaatsen, besturen, casten, tab Muziek).
- Versie 0.20.53 in alle `package.json`'s, `app/app.json` (versionCode 20053) en beide lockfiles. Server, website, app en
  accountservice (tv-speler) veranderen. Na de release: server, accountservice en app bijwerken.
- Eigenaar (18 dec): "Voeg de 2 PR's bij elkaar": PR #243 (Sonarr-/Radarr-link, andere thread) samengevoegd in PR #242;
  één release 0.20.53. PR #243 gesloten.

### Ook in 0.20.53: CLAUDE.md met repo-kaart en budgetregels, AGENTS.md (PR #244, samengevoegd in PR #242)

- `CLAUDE.md` kreeg een kaart van de repo, verboden paden, een lees- en zoekbudget en zuinige check-commando's;
  `AGENTS.md` is een symlink naar `CLAUDE.md`. Eigenaar (18 dec): "Voeg de PR's samen": PR #244 in PR #242, gesloten.

### Ook in 0.20.53: Sonarr- en Radarr-link nooit naar een containernaam (PR #243, samengevoegd in PR #242)

- Eigenaar (18 dec, screenshot van het ⋯-menu van The Good Doctor): "Openen in Sonarr" ging naar
  `http://sonarr:8989/series/the-good-doctor`, het adres waarmee Vidalune Sonarr in Docker bereikt; een browser kent
  die containernaam niet. Het veld "Adres in de browser" (0.20.47) was leeg.
- Nu (`browserBase` in `backend/src/services/arr.ts`): is "Adres in de browser" leeg en is het adres van Sonarr/Radarr
  een kale naam zonder punt (`isContainerHost`), dan gebruiken de link en de knop Openen het adres waarmee de browser
  Vidalune zelf opende, met de poort van Sonarr/Radarr (thuis `http://192.168.1.10:32400` → `http://192.168.1.10:8989`).
  Via vidalune.com (relay, app.vidalune.com) zegt dat niets over het thuisnetwerk: dan geen link in plaats van een
  kapotte. Een ingevuld "Adres in de browser" gaat altijd voor. `/api/admin/arr` geeft `opensAt` mee; Beheer >
  Koppelingen (website en app) verbergt dan Openen en vraagt om het adres in de browser.
- Tests: backend (`title-delete.test.ts`: link via het adres van de browser, niets via vidalune.com, ingevuld adres
  wint; `isContainerHost`/`browserBase`), `arr.test.ts` (`opensAt`), website `ArrSettings.test.tsx`, app
  `adminSettings.test.ts`. App 578, frontend 573 tests; typechecks slagen.


## Versie 0.20.54 (muziekoverzicht op de tv met grote hoezen)

- 0.20.53: PR #242 (met #243 en #244) gemerged 18 dec door de eigenaar.
- Eigenaar (18 dec, foto van Muziek op de tv): "De eerste lijst van muziek staat niet mooi op de tv". De snelkeuzes
  bovenaan het overzicht waren smalle regels met een klein hoesje (gemaakt voor de telefoon) en stonden op de tv in één
  kolom op de linkerhelft. Nu op de tv één rij grote hoezen met titel en artiest (`AlbumTile`, met focusrand en gloed),
  zoals de rijen op de andere tv-schermen; de rijen eronder (Radio voor jou, laatst geluisterd, nieuw) iets groter en
  met ruimte voor de gloed (`tvMusicLayout` in `app/src/lib/music.ts`). Telefoon ongewijzigd.
- Test: `music.test.ts` (`tvMusicLayout`). App-typecheck slaagt. Op de tv te bekijken.
- **Besturing van de muziek op de tv zoals de filmspeler** (eigenaar 18 dec: "De besturing van de muziek is beetje
  clunky [...] het is niet zoals films en series"). Eerst sprongen de pijltjes alleen langs zeven knoppen, spoelen kon
  niet en de afspeel-/spoeltoetsen deden niets. Nu (`lib/tvMusicRemote.ts`, `TvMusicPlayer.tsx` met `RemoteKeys`): zonder
  iets gekozen OK = pauze/afspelen en ←/→ = 10 s spoelen (vasthouden gaat sneller); ↑/↓ = knoppenrij met de pauzeknop
  gekozen (wit en iets groter, zoals de filmspeler), ←/→ door de rij, OK drukt, ↑/↓/Terug of 6 s niets zet hem weg;
  Wachtrij: ↑/↓ door de lijst, OK speelt, Terug terug naar de rij; Terug zonder iets open sluit het scherm (muziek speelt
  door). Afspeel/pauze, spoeltoetsen (30 s) en volgend/vorig nummer (nieuw in `RemoteKeysView.kt`, ook in `remoteKey`)
  werken altijd. Test `tvMusicRemote.test.ts`; app 601 tests en typecheck slagen. Kotlin pas bij de release gecompileerd;
  op de tv te bevestigen.
- Versie 0.20.54 in alle `package.json`'s, `app/app.json` (versionCode 20054) en beide lockfiles. Alleen de app
  verandert, dus de release bouwt de APK en het `.aab`.

## Versie 0.20.55 (muziekoverzicht op de tv: nette focusrand, rij in het midden)

- 0.20.54: PR #245 gemerged 18 dec door de eigenaar; release `v0.20.54` compleet (APK, `.aab`, beide `.deb`'s, `setup.exe`).
- **Focusrand en schuiven op het muziekoverzicht van de tv** (eigenaar 18 dec, twee foto's: "De paarse ring erom heen is
  niet heel netjes en als je naar beneden gaat doet hij niet die rij netjes in het midden zetten"). Rand: hoes, rand en
  optillen hadden verschillende hoeken (hoes klein, rand bij de radio groot) en de hoes werd op Android niet mee afgerond;
  nu één hoek voor hoes, rand en optillen (`TILE_CORNER`, ook op het plaatje zelf), en de radiotegels zonder tweede
  schaduw. Schuiven: Vidalune schuift het overzicht zelf zodat de rij met de focus (met kop) in het midden staat
  (`rowScroll`, `scrollsChildToFocus` uit, zoals de persoonspagina); rijen met ruimte boven en onder voor het optillen en
  de gloed. Op de tv te bekijken.
- Versie 0.20.55 in alle `package.json`'s, `app/app.json` (versionCode 20055) en beide lockfiles. Alleen de app verandert,
  dus de release bouwt de APK en het `.aab`.

## Versie 0.19.11

### Voortgang bewaren bij casten vanuit de app (ook op de achtergrond)
Gevraagd door de eigenaar (2 okt, "zonder dat ik 5 euro moet betalen"). Niet zelf mergen zonder toestemming.
- De app slaat tijdens het casten de voortgang op direct vanuit de voortgangsmelder van de Cast SDK
  (`client.onMediaProgressUpdated`, native), niet meer via een React-effect: dat wachtte op de
  achtergrond. Bij het einde van het casten (ook op de tv gestopt) wordt de laatste positie van de tv
  bewaard. `app/src/app/play/[kind]/[id].tsx`, `tvFilePosition` in `app/src/lib/cast.ts`.
- Nog door de eigenaar te testen op een echte telefoon + Chromecast (scherm op slot tijdens het kijken).

## Versie 0.19.12

### Cast, veilige bibliotheekpaden en APT-repository
PR #88 (veiligere paden en APT) en PR #89 (Cast HLS-duur en ondertitelstijl) zijn gemerged. Release
`v0.19.12` is gecontroleerd (APK + beide `.deb`'s). Remux/transcode-casts gebruiken HLS VOD zodat de tv
een eindige duur ziet; web en app sturen de opgeslagen ondertitelstijl mee. De regressietests slagen.
- Nog door de eigenaar te testen: een film van volledige lengte op een echte Chromecast en de eigen NAS.
- De eerste HLS-layout voor gekopieerde video leest keyframes uit het hele bestand; meet de opstarttijd
  op de server met twee cores en los dit op als de wachttijd onaanvaardbaar is.
- Na uitrol van de cloud-image: `apt update` en installatie/upgrades op een schone Debian-installatie
  controleren.

## Versie 0.19.13

### Library-grid Play/details en player loading
PR #90 is gemerged en release `v0.19.13` is compleet. De eigenaar wil de extra Play- en uitroeptekenknoppen
op posters verwijderen; de player-laadstatusfix blijft behouden.

## Versie 0.19.14

### Seerr-kaarten openen lokale metadata
Verwijder de Play- en uitroepteken-overlayknoppen van bibliotheekposters en cataloguskaarten. Een klik op
een Seerr/TMDB-kaart van een lokaal beschikbare film of serie opent de bestaande lokale metadata- en
trailerpagina; een titel die niet lokaal staat opent de Seerr-detail-/aanvraagpagina. Zet boven de
catalogusrijen vanaf Trending een duidelijke scheidingslijn met uitleg dat titels eronder mogelijk niet
in de bibliotheek staan. Release `v0.19.14` is compleet gepubliceerd.

## Versie 0.19.15

### Genre-/categoriepagina's voor bibliotheek en Seerr
PR #92 is gemerged en release `v0.19.15` is compleet: APK en beide `.deb`-bestanden zijn gecontroleerd.
De release bevat `/genres` op web en een eigen Categorieën-tab in Android, beide met bronkeuze
  (bibliotheek/Seerr) en film-/seriefilter. Bibliotheekcategorieën gebruiken bestaande genre-aantallen;
  Seerr-categorieën worden alleen getoond als de eerste resultaatpagina titels bevat, met gepagineerde
  resultaten. Lokale Seerr-titels openen lokale metadata/trailers; overige titels openen de aanvraagpagina.
- Lege resultaten, API-fouten en uitgeschakelde Seerr krijgen expliciete statussen. Lokale categorieën
  blijven beschikbaar zonder Seerr. Engelse en Nederlandse teksten zijn toegevoegd.
- De Debian-packagebuild en installatietests zijn uiteindelijk groen afgerond na tijdelijke GitHub-runnerproblemen.

## Versie 0.19.16

### Desktop/tablet topnavigatie en gecombineerde genrepagina
PR #93 is gemerged en release `v0.19.16` is compleet (APK + beide `.deb`-bestanden gecontroleerd).
- Vervang op desktop en tablet de verticale sidebar door een donkere horizontale topnav: logo links;
  Home, Films, Series, Categorieën, Collecties en Aanvragen in de navigatie; zoeken, serverwissel,
  Account en Beheer rechts. Content benut de volledige breedte.
- Mobiele navigatie en app-bottom-tabs blijven ongewijzigd. Watchlist en Favorieten blijven bereikbaar
  via Account.
- Plaats de begroeting als overlay in de Home-hero, zodat de achtergrondfoto direct onder de topnav
  begint en niet door een los begroetingsblok omlaag wordt geduwd.
- Neem Seerr-items op in dezelfde virtuele grid op Films en Series, met bronkeuze Alles/Bibliotheek/Seerr.
  Verberg in Alles catalogusdubbelen die al lokaal staan; behoud bibliotheekfilters en maak hun bereik duidelijk.
- Laat `/genres` standaard bibliotheek en Seerr combineren: gelijke genrenamen samenvoegen, lokale
  resultaten en catalogustitels tonen, catalogusdubbelen voor items die al lokaal beschikbaar zijn
  onderdrukken, en bronkeuze behouden. Werkt ook wanneer Seerr uitstaat en toont duidelijke fout-/leegstatussen.
- Maak Genres een desktopnav-dropdown met directe film-/seriegenrekeuzes; mobiel houdt de bestaande
  Genres-link. De links openen de gecombineerde genrepagina op de gekozen categorie.
- Ondersteun Engels en Nederlands. Lokaal gecontroleerd: 62 frontendtestbestanden (270 tests),
  frontend/backend/cloud-typechecks, Android-typecheck, app-tests (109 tests), ESLint en frontend-productiebuild slagen.
- Visuele browsercontrole blijft nog te doen: de ingebouwde browser blokkeert localhost en de lokale backend draait niet.

## Versie 0.19.17

### Home-hero, Seerr in Films/Series en directe genrekeuze
PR #94 is gemerged en release `v0.19.17` is compleet (APK + beide `.deb`-bestanden gecontroleerd).
- Laat de Home-heroafbeelding direct onder de topnav beginnen; de begroeting ligt als overlay in de hero.
- Voeg Seerr toe aan dezelfde grid op Films en Series, met bronkeuze Alles/Bibliotheek/Seerr en zonder lokale dubbelen.
- Maak genrekeuze direct bereikbaar via een dropdown in de desktopnav; houd de mobiele Genres-link ongewijzigd.
- Laat de genrepagina gecombineerde lokale/Seerr-resultaten tonen, ook wanneer hij vanuit de dropdown met een genre opent.
- Ondersteun Engels en Nederlands; geen verwijzing naar andere catalogusdiensten in de UI.

## Versie 0.19.18

### Herstel zichtbaarheid dropdown Genres en filters voor Seerr
PR #95 is gemerged en release `v0.19.18` is compleet: APK en beide `.deb`-bestanden zijn gepubliceerd.
- De Genres-dropdown zat binnen een horizontaal scrollbare nav en werd daardoor verticaal afgeknipt.
- Render het menu buiten die scrollcontainer; behoud positionering, buitenklik en Escape-sluiten.
- Toon het volledige filterpaneel ook bij Seerr. Genre, jaar en minimumbeoordeling filteren catalogustitels;
  kijkstatus, resolutie en HDR blijven zichtbaar maar uitgeschakeld omdat die alleen voor lokale bestanden gelden.
- De Seerr-discoverresponse geeft nu ook de rating door wanneer Seerr die bevat; catalogusfilters ondersteunen
  pagineren wanneer een vroege pagina geen overeenkomsten oplevert.
- Lokaal gecontroleerd: 168 frontendtestbestanden (271 tests), Seerr-backendtests (12), backend/frontend-typechecks,
  ESLint en frontend-productiebuild slagen.

## Versie 0.19.19

### Seerr-filters op Films en Series
PR #96 is gemerged en release `v0.19.19` is compleet (APK + beide `.deb`-bestanden gecontroleerd).
Seerr-catalogusfilters ondersteunen genre, jaar en minimumbeoordeling; lokale kijk-/bestandsfilters zijn uitgeschakeld.

## Versie 0.19.21
PR #98 is gemerged. Deze versie bevat de cast-remote-fixes en de basis voor publieke SEO.

### Mobiele cast-afstandsbediening en SEO-basis
- Op mobiel tijdens casten een remote-layout tonen in plaats van een lege/lokale videoweergave; desktopbediening behouden.
- Bovenaan apparaatnaam; grote poster/achtergrond met huidige titel en voortgang.
- Tijdens een cast stopt de castknop rechtsboven de sessie; verwijder het dubbele statusicoon links.
- Een fout bij het openen van de Chromecastlijst mag niet zeggen dat het casten niet is gestart.
- Grote play/pauze centraal, 10 seconden terug/vooruit en ruime seekbar.
- Onderaan compacte volume-, audio/ondertitel- en meer-acties, met een duidelijke stopcast-optie.
- In de app dezelfde bediening, inclusief echte receiver-volume/mute en portraitweergave tijdens casten.
- Lokale playback-specifieke instellingen niet tonen in de remote; normale app/webnavigatie behouden waar passend.
- Ondersteun Engels en Nederlands; lokale tests/builds worden niet uitgevoerd op de ontwikkel-pc; GitHub CI verifieert de PR.

## Versie 0.19.22

PR #99 is gemerged en release `v0.19.22` is gecontroleerd (APK + beide `.deb`'s).

### Gestructureerde metadata voor publieke pagina's
- JSON-LD voor `SoftwareApplication` en `Organization` met releaseversie, besturingssystemen en het bestaande prijsbereik.

## Versie 0.19.23

PR #100 is gemerged en release `v0.19.23` is gecontroleerd (APK + beide `.deb`'s).

### Sonarr- en Radarr-integratie
- Optionele integraties, alleen voor beheerders; API-sleutels worden uitsluitend op de server bewaard.
- Verbinding testen en bestaande films/series met status tonen; directe link naar de betreffende dienst.
- Verwijderen via Vidalune; bestanden standaard behouden en alleen wissen na expliciete bevestiging.

## Versie 0.19.24

### Blijvend geoptimaliseerde kopieën
- Maak per film of aflevering een extra H.264/AAC-MP4-kopie op een compatibel profiel (720p of 1080p); laat het origineel onaangeroerd.
- Sla kopieën op in de Vidalune-datamap, buiten de gescande bibliotheek; valideer de bronfingerprint en verwijder verouderde kopieën veilig.
- Zet werk serieel en met lage CPU-prioriteit in de wachtrij; pauzeer tijdens scans of playback en toon voortgang/fouten.
- Gebruik een opgeslagen kopie automatisch als afspeelapparaat anders live videotranscoding nodig heeft; behoud audiokeuze, ondertitels, seek, HLS en Chromecast.
- Test met een volledige film op zwakke hardware; Quick Setup volgt hierna.

## Volgende versie

### 0.19.25: Quick Setup
- Begeleid de beheerder door bestaande bibliotheken, TMDB, ondertiteling, relay, Seerr, Sonarr en Radarr.
- Herken bestaande configuratie, maak optionele stappen overslaan en later hervatten, en behoud de instellingen van Docker- en `.deb`-installaties.

### Mee te nemen in de eerstvolgende update (alleen onthouden, nog niet bouwen)
- Meld Docker-interne adressen (zoals `172.18.0.14`) niet meer als `lan`-endpoint in `localEndpoints` (`backend/src/services/cloud.ts`); ze zijn onbereikbaar voor andere apparaten. Een Docker-adres is niet betrouwbaar te onderscheiden van een echt LAN-adres in hetzelfde bereik; bedenk eerst hoe (bijvoorbeeld de bridge-interfaces overslaan). Gemeld 8 okt.

### DNS-recordlimiet (gemeld 8 okt; stap 1 gebouwd in 0.19.43, stap 2 en 3 alleen onthouden)
Cloudflare staat in de zone `vidalune.com` **200 DNS-records** toe (16 in gebruik op 8 okt). Elke gekoppelde server kost één A-/AAAA-record (`upsertAddress`), dus er passen ongeveer 180 servers; de tijdelijke ACME-TXT-records hebben ook een vrije plek nodig.
1. **Opschonen van weesrecords** (eerst, klein):
   - Record verwijderen als de server niet meer actief is. Primair signaal is **heartbeatstilte** (`lastSeenAt` ouder dan een grens, bijvoorbeeld 24 uur), omdat de heartbeat een uitgaande verbinding is die ook door NAT en firewalls heen werkt. De bestaande poortprobe (`HEAD https://<host>:<poort>/api/server/direct/health`, nu in de heartbeat) is alleen een tweede controle vóór het verwijderen, en moet daarom ook los van een heartbeat kunnen draaien.
   - Een server die terugkomt maakt het record bij de eerstvolgende heartbeat (binnen 5 minuten) vanzelf opnieuw aan; het certificaat en de sleutel staan op de server en blijven geldig. Verwijderen is dus goedkoop en veilig.
   - Gaten die nu al bestaan: `DELETE /api/server` (server wist zichzelf) en de `prune`, die na 30 dagen stilte de serverrij verwijdert, laten het record staan, en met de rij is dan ook de koppeling weg. Verwijder het record eerst, en vergelijk daarnaast periodiek de records met het commentaar `Vidalune direct server access` bij Cloudflare met de serverlijst in de database.
   - Waarschuw in het CEO-paneel bij ~160 van 200 records. Twee records wezen op 8 okt naar hetzelfde IP (`86.82.78.47`); controleer of een daarvan een oude testserver is.
2. **Meer ruimte kopen**: een hoger Cloudflare-plan heeft een veel hogere recordlimiet; zoek het exacte aantal op in het dashboard.
3. **Geen record per server meer** (groot, pas plannen zodra het richting ~100 servers gaat): eigen autoritatieve DNS voor een subdomein.
   - Delegeer bijvoorbeeld `media.vidalune.com` bij Cloudflare met twee NS-records naar eigen nameservers; de accountservice (of een kleine aparte DNS-dienst) beantwoordt `<id>.media.vidalune.com` uit de database. Dan is er geen recordlimiet en zijn wijzigingen direct.
   - De DNS-01-uitdaging voor certificaten moet daar ook beantwoord worden (TXT uit eigen opslag of via een CNAME van `_acme-challenge`); de bestaande uitgifteketen (`cloud/src/direct-certificate.ts`) blijft verder gelijk.
   - Nadeel: een eigen DNS-dienst die altijd bereikbaar moet zijn (minimaal twee nameservers, UDP en TCP poort 53), met bewaking. Valideer eerst of Cloudflare NS-delegatie van een subdomein op jouw plan toestaat.
   - Let ook op de Let's Encrypt-limiet van ongeveer 50 nieuwe certificaten per week per hoofddomein (controleer in hun documentatie); die geldt los van DNS en kan bij een piek aan nieuwe klanten eerder knellen.

## Gemeld tijdens het testen

- **Leeg strookje onder de zijbalk van Beheer** (gebouwd in 0.20.28; eigenaar 9 dec, screenshot van het Dashboard op 0.20.27: helemaal
  naar beneden scrollen geeft onderaan een gat). Oorzaak: `<main>` heeft `pb-16` (`Layout.tsx`) en de zijbalk van Beheer
  is sticky en één scherm hoog (`AdminLayout.tsx`); valt pas op als de pagina langer is dan het scherm (het Dashboard
  werd langer door de extra regel bij Opslag). Voorstel: in Beheer loopt de zijbalk door tot de onderkant, de inhoud
  houdt wat ruimte. Besluit eigenaar (9 dec): "nog niet gebouwd, niet echt belangrijk".

- **Tv: filters op de genrepagina blijven staan** (eigenaar 5 dec, foto van Genres > Action op de tv: het menu bovenaan
  moet inklappen zodra je naar beneden gaat; nog niet bouwen tot hij het zegt). Oorzaak (`GenreBrowser.tsx`): titel,
  uitleg, Bibliotheek/Seerr, Films/Series en "Alle genres" staan vast boven de lijst (`header` buiten de `FlatList`), dus
  op een scherm van 540 hoog blijft voor de posters maar ruim één rij over. Voorstel (alleen tv): zodra een poster de
  focus krijgt klapt het blok in tot één regel (genrenaam met "Filters" en de huidige keuze, bv. "Bibliotheek · Films"),
  vloeiend; ↑ vanaf de bovenste rij klapt het weer uit met de focus op de filters. Telefoon: het blok schuift mee
  omhoog met de lijst. Samen met de schaduw in 0.20.23.

- **Tv: meer schaduw onder de menubalk op Home** (eigenaar 5 dec, foto van Jack Ryan op 0.20.22: "Menu boven aan is goed
  nu, misschien in de volgende update iets meer schaduw zodat een meer belichte foto ook goed bedekt wordt"; de lijnen
  zijn dus weg). Nu: verloop over de hero `opacity` 0,85 en 130 hoog (`TV_TOP_BAR` + `SHADE_BELOW` 70, `TvTopBar.tsx`).
  Voorstel: volle dekking (1) en ongeveer 110 onder de balk, zodat een lichte foto bovenin donkerder wordt; de foto zelf
  blijft 0,9. Alleen de tv; meenemen in de volgende update als de eigenaar het zegt.
  Voorbeeld (nu/voorstel) naar de eigenaar; "Ja dat is goed" (5 dec). Gebouwd voor 0.20.23 (lokaal, nog geen
  versienummer of PR): `SHADE_BELOW` 110, verloop volledig dekkend. App 457 tests en typecheck slagen. Op de tv te bekijken.

- **Quick Setup, profielen en adaptieve kwaliteit** (vraag eigenaar 5 dec: "kan dat in 1 update?"; nog niet bouwen tot
  hij het zegt). Advies: drie aparte versies, in deze volgorde. (1) Quick Setup (server en website: herkennen wat al
  staat, stappen overslaan en later verder, Docker en `.deb`); middelgroot. (2) Profielen: groot, raakt bijna alles
  (voortgang, kijklijst, favorieten, voorkeuren, Verder kijken per profiel; migratie; profiel kiezen op website,
  telefoon, tv en bij casten). (3) Adaptieve kwaliteit: meerdere kwaliteiten tegelijk omzetten in één HLS-lijst; kan
  alleen met een grafische encoder, dus niet te testen op de Athlon (haalt één 1080p-omzetting al niet). Navragen:
  wat profielen moeten kunnen (kinderprofiel, pincode) en of adaptieve kwaliteit wacht op nieuwe hardware.
  Eigenaar (5 dec): "Doe eerst profielen maar". Keuzes: kinderprofiel met leeftijdsgrens (keuring van TMDB; titels
  erboven of zonder keuring niet te zien), pincode optioneel per profiel, hooguit 5 profielen per account, de eigenaar
  van het account beheert zijn profielen. Gebouwd als 0.20.21 (zie daar).

- **Tv: "Skip credits" onder de kaart met de volgende aflevering, kaart te groot** (eigenaar 4 dec, foto van Jack Ryan op
  0.20.19; nog niet bouwen tot hij het zegt). Oorzaak "Skip credits" (code nagelopen): zolang het beeld klein is
  (`postPlay`) krijgt `TvPlayer` `upNext: null`, en de overslaanknop verbergt zich alleen als `upNext` er is; dus staat hij
  onder de nieuwe kaart. Fix: geen overslaanknop zolang de kaart er staat (`showNext`). Kaart: op de tv 460 breed (bijna de
  helft van 960) met een grote still, 3 regels tekst en knoppen van 58. Voorbeelden naar de eigenaar: A (zelfde opbouw,
  330 breed, still 150 hoog, 2 regels, knoppen 44, beeld iets groter 44 %) en B (still klein naast de tekst, 400 breed,
  beeld 52 %). Eigenaar (4 dec): "Doe B maar, bouw het maar"; gebouwd voor 0.20.20 (zie daar).

- **Tv-persoonspagina: rijen niet goed in beeld bij een lange biografie** (eigenaar 3 dec, foto van een acteur op de tv;
  nog niet bouwen tot hij het zegt). Oorzaak (code nagelopen, `app/src/app/person/[id].tsx`): op de tv klapt de biografie
  helemaal open zolang hij de focus heeft (anders 7 regels). Bij ↓ naar de eerste rij schuift Android de pagina op de
  lengte van de open tekst; daarna klapt de tekst dicht, schuift alles omhoog en staat de rij tegen de bovenrand (kop "In
  je bibliotheek" weg, posters afgesneden, de rij eronder half in beeld). Hoe langer de tekst, hoe verder het misgaat.
  Voorstel: op de tv schuift Vidalune zelf (`scrollsChildToFocus` uit, zoals op Home): de rij met de focus inclusief kop
  in het midden (`rowScroll`), opnieuw na een lay-outwijziging; de biografie terug naar boven. Ook de film- en
  seriepagina nalopen (zelfde ingebouwde schuiven). Alleen de app; samen met de tv-bovenbalk in 0.20.20.

- **Tv-bovenbalk: "My list" en "Admin" staan erin, het zoekicoon valt over "Admin"** (eigenaar 3 dec, foto van de tv op
  0.20.19; nog niet bouwen tot hij het zegt). Oorzaak (code nagelopen): sinds 0.20.17 zijn Mijn lijst en Beheer schermen in
  de tabbladen met `href: null` (verborgen). De tabbalk van de telefoon slaat die over; `TvTopBar` tekent alle routes, dus
  ook die twee (met een leeg rondje als icoon, want ze staan niet in `ICONS`). De balk wordt te breed: Account valt rechts
  van het scherm en het zoekicoon schuift over "Admin". Voorstel: `TvTopBar` slaat verborgen tabbladen over
  (`tabBarItemStyle` met `display: 'none'`, zoals expo-router ze markeert), met een test; de tv houdt dan Home, Films,
  Series, Genres, Zoeken en Account (zoals vóór 0.20.17; Beheer hoort niet op de tv, Kijklijst/Favorieten staan onder
  Account). Alleen de app; wordt 0.20.20.

- **Aftiteling: beeld klein linksboven en de volgende aflevering rechtsonder, ook in de app en op de tv** (eigenaar 3 dec,
  screenshot van de website: "kan je dat ook maken voor op de app en tv"; "Dit bedoel ik"). Website doet het al
  (`postPlay` in `Player.tsx`); app/tv tonen alleen een kaart over het volle beeld. Voorstel: beeld krimpt vloeiend naar
  linksboven, still van de volgende aflevering vervaagd erachter, kaart rechtsonder (still, code, lengte, titel,
  beschrijving) met "Volgende aflevering" (aftellen) en "Aftiteling kijken"; tv: focus op Volgende, → naar Aftiteling
  kijken, Terug ook. Alleen app, wordt 0.20.19. Eigenaar (3 dec): "Bouw het maar"; gebouwd in 0.20.19 (zie daar).

- **Nieuwe Home in de app (telefoon)** (eigenaar 2 dec, screenshot van een grote streamingdienst: "Kan je de app versie
  zoals dit maken maar hou het in de vidalune style benoem niks over Netflix"; nog niet bouwen tot hij het zegt).
  Voorbeeld gemaakt: bovenin logo, cast en zoeken, daaronder knoppen Series, Films, Genres (uitklappen) en Collecties;
  grote kaart met paarse gloed (titel, soort/genres/jaar, Afspelen en + Kijklijst); Verder kijken als hoge kaarten met
  voortgang en ⓘ; rijen met labels (Nieuw toegevoegd, Nieuwe aflevering); scheidingslijn Catalogus ontdekken met
  Trending. Eigenaar: Films en Series stonden dubbel (bovenin en in de tabbalk); tabbalk nu Home, Zoeken, Mijn lijst
  (kijklijst en favorieten), Account. "Populair op deze server" (nieuw serverwerk) mag maar hoeft niet: voorstel eerst
  weglaten. Grote kaart: voorstel zoals website en tv (wat je aan het kijken bent, anders de nieuwste titel).
  Eigenaar (2 dec): "Bouw het maar"; gebouwd in 0.20.17 (zie daar).

- **Pagina per persoon uit de cast** (eigenaar 2 dec: "bij elke persoon van de cast als je er op klikt [...] op de website,
  app en tv dat er gegevens komt van de persoon, leeftijd, waar vandaan en social media, en of films/series waar ze
  ingespeeld hebben"; nog niet bouwen tot hij het zegt). Voorstel: TMDB `/person/{id}` met `external_ids` en
  `combined_credits` (eigen sleutel of via vidalune.com; daar nieuwe toegestane vraag in `cloud/src/tmdb.ts`), een dag
  bewaard; pagina met foto, naam, geboortedatum/leeftijd (of overleden), geboorteplaats, biografie, rij "In je
  bibliotheek" en de rest (opent de aanvraagpagina met Seerr). Besluit eigenaar (2 dec): social media alleen op website en
  telefoon, niet op de tv. Voorgesteld als 0.20.16.
  Eigenaar (2 dec): "Bouw het maar"; gebouwd in 0.20.16 (zie daar).

- **Tv-speler: lange ondertitelnaam duwt de knoppen uit beeld** (eigenaar 27 nov, foto van Shang-Chi op de tv: "CC ·
  English · GalaxyRG256 - Shang.Chi.and.the.Legend…1080p.BluRay.DDP5…" en rechts geen knoppen meer; nog niet bouwen tot
  hij het zegt). Oorzaak (`TvPlayer.tsx`, label naast de tijd): de tekst heeft wel `numberOfLines={1}` maar geen
  `flexShrink`/maximale breedte, dus hij neemt zijn volle breedte en Ondertitels/Audio/Volgende vallen rechts weg. De naam
  komt uit `subtitleLabel` (taal plus de releasenaam van een opgehaalde ondertitel). Voorstel: in het label alleen de taal
  ("CC · English", eventueel "· Geforceerd"), en het label mag krimpen met "…" zodat de knoppen altijd in beeld blijven.
  Ook nakijken: de webspeler op de Chromecast (`ccLabel` in `cloud/web/cast/overlay.js`). Meenemen in 0.20.15 (nog niet
  gepusht als PR) als de eigenaar het zegt.
  Eigenaar (27 nov): "Bouw het maar want dat is wel een belangrijke update"; gebouwd in 0.20.15 (zie daar).

- **Tv: "No direct media endpoint is reachable."** (eigenaar 26 nov, foto; nog niet bouwen tot hij het zegt). De app
  vraagt elk direct adres van de server (HEAD op `/api/media/:id/stream`, 4 s per adres, `streamFrom` in
  `app/src/lib/playback.ts`) en geeft op als geen antwoordt. De bediening (via vidalune.com) werkte wel. In Docker is
  het enige thuisnetwerkadres dat de server meldt het adres van de container (`localEndpoints`, `cloud.ts`; bekend punt
  onder "Mee te nemen"), dus thuis speelt de tv via het publieke adres (`<id>.media.vidalune.com`, via de router terug
  naar binnen). Hapert internet, verandert het publieke IP (DNS volgt pas bij de volgende heartbeat, tot 5 min) of
  staat de poort dicht, dan speelt thuis niets. Voorstel: (1) het echte thuisadres van de host melden (instelbaar in
  Beheer, of Docker met `network_mode: host`), zodat thuis kijken niet van internet afhangt; (2) de speler wacht en
  probeert opnieuw ("Server zoeken…") in plaats van meteen de fout; (3) Nederlandse tekst. Gevraagd: alle titels of
  één, werkt de website wel, wat Beheer > Vidalune-account zegt over DNS/certificaat/poort, en of internet of de
  router net weg was.
  Eigenaar (26 nov): Beheer > Vidalune-account stond op DNS "Waiting", certificaat "Waiting", poort "Not reachable";
  "Het heeft wel gewerkt" bedoelde: het directe adres werkte eerder wel (dus nieuw sinds vandaag, niet hersteld).
  Logboeken van accountservice en server gevraagd om te zien waarom DNS niet meer bijgewerkt wordt.
  Oorzaak gevonden (26 nov): server meldt "Vidalune account service not reachable: … timeout"; `vidalune-cloud` meldt
  "Cloudflare DNS request failed: Unable to authenticate request": Cloudflare weigert de API-sleutel
  (`CLOUDFLARE_API_TOKEN`, verlopen of ingetrokken). Cloudflare zelf antwoordt snel. De heartbeat wacht op Cloudflare
  en de poorttest en duurt zo langer dan de 10 s van de server. Eigenaar: nieuwe sleutel maken (Zone DNS Edit + Zone
  Read voor vidalune.com) en in de omgeving van `vidalune-cloud` zetten. Voorstel voor Vidalune: heartbeat meteen
  beantwoorden (DNS en poorttest op de achtergrond), waarschuwing in het Control Center bij een geweigerde
  Cloudflare-sleutel, de reden op Beheer > Vidalune-account, thuis via het eigen netwerk, speler probeert opnieuw.
  Opgelost door de eigenaar (26 nov): nieuwe Cloudflare-sleutel op de VPS, werkt weer. Het secret
  `CLOUDFLARE_API_TOKEN` in GitHub wordt nergens gebruikt (mag weg). Voorstel hierboven nog niet gebouwd.

- **Hervatpunt na kijken op een ander apparaat klopt niet** (eigenaar 26 nov: "als je bijvoorbeeld op de website hebt
  gekeken en dan verder gaat kijken hij niet meer goed oppakt waar je gebleven was"; nog niet bouwen tot hij het zegt).
  Code nagelopen: het openen van een titel haalt het hervatpunt altijd vers op (app en website, `play-item` met
  `staleTime` 0). Wel gevonden: een speler die open blijft staan (op pauze) bewaart bij sluiten altijd zijn eigen,
  oude plek (`saveRef` in `play/[kind]/[id].tsx`; website bij `pagehide`/verlaten, `Player.tsx`), ook als er intussen
  elders verder gekeken is; die overschrijft dan het nieuwe hervatpunt. Met 0.20.14 gebeurt dat op de tv ook na een
  half uur vanzelf. Voorstel: bij sluiten alleen opslaan als de positie sinds de laatste opslag veranderd is, en een
  speler die lang op pauze stond eerst het hervatpunt van de server vragen voor hij verder speelt. Gevraagd: waar hij
  verder keek (tv, telefoon, website) en of de speler daar nog openstond.

- **Tv-app staat na uren nog op dezelfde pagina** (eigenaar 26 nov: "een timer erop zetten dat de app op de tv [...]
  uiteindelijk afsluit of herstart als je een poosje niet gekeken hebt"; na een paar uur stond dezelfde serie nog open;
  nog niet bouwen tot hij het zegt). Android houdt de app in het geheugen als de tv uit/screensaver gaat; de app luistert
  alleen naar `AppState` voor verversen (`_layout.tsx`, `session.tsx`), niet om terug te gaan. Voorstel (alleen tv):
  komt de app terug na langer dan een uur weg (of een uur zonder toets terwijl er niets speelt), dan terug naar Home
  met verse lijsten, zonder de app echt te sluiten of opnieuw te starten (Android raadt afsluiten af, herstarten is
  trager). Een gepauzeerde speler: positie bewaren en sluiten. Gevraagd: hoe lang, en ook bij een gepauzeerde film.
  Eigenaar (26 nov): "een half uur beter, misschien een kwartier zelfs want zo hou je wel de boel schoon". Advies: een
  half uur (een kwartier is kort bij even eten of bellen met de film op pauze; de plek blijft wel bewaard). Nog
  gevraagd: kwartier of half uur, gepauzeerde film ook sluiten, en of het gebouwd mag worden (0.20.14).
  Eigenaar (26 nov): "Doe maar een half uur, bouw het maar"; gebouwd in 0.20.14 (zie daar).

- **Na internetuitval komt de server niet meer terug** (eigenaar 26 nov: "Nadat de server internet verloren is herpakt
  hij de boel niet meer verder op"; nog niet bouwen tot hij het zegt). Vermoedelijke oorzaak (code nagelopen, niet op zijn
  server gemeten): de relaytunnel (`backend/src/services/relay-client.ts`) herstelt alleen bij een `close`-event. Valt
  het internet stil weg, dan komt dat nooit: de server stuurt zelf niets over de tunnel, dus TCP merkt niets, en de
  accountservice (die elke 25 s pingt, `cloud/src/relay.ts`) sluit zijn kant terwijl het net plat ligt. De server denkt
  dat de tunnel open is (`connected: true`) en de heartbeat elke 5 minuten helpt niet: `start()` doet niets als er al
  een socket is. Voorstel: de server houdt bij wanneer de laatste ping van de relay kwam; na ~60 s zonder ping de tunnel
  afbreken en opnieuw verbinden (en zelf ook pingen), met een test die een stil weggevallen verbinding nabootst.
  Gevraagd: waar hij het zag (vidalune.com/app, de app, Beheer > Vidalune-account) en of een herstart van de container
  het oplost.
  Eigenaar (26 nov): gemerkt tijdens het kijken op de tv. Tweede kandidaat (code nagelopen): de speler van de app
  (`play/[kind]/[id].tsx`, `continueAt`/`retryAt` in `lib/playback.ts`) probeert een afgebroken stream meteen opnieuw,
  hooguit 3 keer op dezelfde plek; zolang het internet weg is mislukken die direct en toont hij een foutmelding, zonder
  te wachten tot de verbinding terug is. Kijkt de tv thuis via het directe adres (`<id>.media.vidalune.com`, via de
  router), dan breekt de stream ook af als alleen het internet weg is. Voorstel: bij een afgebroken stream wachten
  (laadcirkel, "Verbinding kwijt, wacht…") en zelf verder gaan zodra de server weer antwoordt, samen met de fix voor
  de tunnel. Gevraagd: wat de tv toonde (foutmelding, laadcirkel, terug naar inloggen) en of de app opnieuw openen
  het oploste.

- **Wisselen van Stemmen (Normaal/versterken/nacht) duurt even en is niet te zien** (eigenaar 25 nov: "dat is niet
  zichtbaar totdat de stream refreshed wordt"; nog niet bouwen tot hij het zegt). Code nagelopen: de keuze verandert het
  stream-adres (`voice=1`/`level=1` in de URL), dus de server start een nieuwe omzetting van het geluid. In de app
  (`chooseAudioMode` in `play/[kind]/[id].tsx`): eerst opslaan bij het account, dan `/playback`, dan de nieuwe stream
  laden; al die tijd speelt het oude geluid door zonder laadcirkel of melding. Website (`changeAudioPrefs`): nieuwe
  `playbackKey`, de oude stream speelt door tot de nieuwe er is. Voorstel: meteen pauzeren op de huidige plek, laadcirkel
  met "Stemmen aanpassen…" tot de nieuwe stream speelt, op website, telefoon en tv; mislukt het, dan terug naar de oude
  stand met een melding. Navragen op welk apparaat hij het zag.
  Eigenaar (25 nov): "Dat laden moet gewoon algemeen wezen zodat je dat overal kan gebruiken". Dus één gedeeld
  laadscherm voor elke wissel van stream (stemmen, audiospoor, spoelen bij een omgepakte stream, later kwaliteit), op
  website, telefoon en tv, in plaats van iets alleen voor Stemmen. Gebouwd in 0.20.12 (zie daar).

- **Metadata ophalen kan niet op de telefoon** (eigenaar 24 nov; nog niet bouwen tot hij het zegt). Op de website heeft
  een beheerder op de film- en seriepagina een menu (`AdminItemMenu`): Metadata vernieuwen
  (`POST /api/admin/refresh/:type/:id`), Match corrigeren (`FixMatchModal`: zoeken via `/api/admin/match/search`, kiezen
  via `POST /api/admin/match`) en Toevoegen aan collectie (`CollectionPicker`). De app heeft alleen omlaag trekken, dat
  laadt de pagina opnieuw maar vraagt TMDB niets. Server-API bestaat al, dus alleen app-werk. Voorstel: een ⋯-knop naast
  de knoppen op film- en seriepagina, alleen voor beheerders, op telefoon én tv (alles gelijk), met dezelfde drie
  acties; na een andere match naar de nieuwe pagina. Collectie-toevoegen hoorde bij 0.20.12.
  Eigenaar (24 nov): "Doe maar in 0.20.11 bouw het maar"; gebouwd in 0.20.11 (zie daar).

- **Seerr eruit, aanvragen rechtstreeks naar Sonarr/Radarr** (vraag eigenaar 9 dec: "Is het mogelijk om seerr er tussen
  uit te halen? want we hebben al de verbinding met Sonarr en radarr"; nog niet bouwen tot hij het zegt). Kan. Seerr doet
  nu twee dingen: (1) de catalogus (trending, populair, binnenkort, genres, zoeken, details, aanbevelingen, trailers):
  komt dan van TMDB zelf via vidalune.com (nieuwe toegestane vragen in `cloud/src/tmdb.ts`, gedeelde cache); (2)
  aanvragen: eigen tabel in Vidalune (wie, wat, welke seizoenen, status), goedkeuren/afwijzen door de beheerder (bestaat
  al), per gebruiker "mag aanvragen" (bestaat al als `seerr_access`), eventueel automatisch goedkeuren; bij goedkeuren
  zet Vidalune de titel in Radarr (TMDB-id) of Sonarr (TVDB-id uit TMDB, alleen de gekozen seizoenen gevolgd) met een
  standaard kwaliteitsprofiel en hoofdmap uit Beheer > Koppelingen, en laat zoeken. Voortgang rechtstreeks uit de wachtrij
  van Sonarr/Radarr; melding aan de aanvrager als het er staat. Open vragen: Seerr helemaal weg of als keuze laten
  staan; bestaande aanvragen eenmalig overnemen; altijd goedkeuren of per gebruiker automatisch. Groot: twee versies
  (eerst catalogus, dan aanvragen).
  Stap 1 en 2 gebouwd in 0.20.26 (zie daar).
  **Besluit eigenaar (9 dec): Seerr blijft, als keuze naast Vidalune** ("seerr gewoon op de achtergrond te houden voor
  mensen die dat willen [...] en wie het direct wilt doen dan kan dat ook gewoon"; "Ja zo bedoel ik het"). De keuze is
  per server (de beheerder), niet per kijker. Stap 3 is dus geen "Seerr weghalen" maar een kleine opruimronde (nog niet
  bouwen tot de eigenaar het zegt): nieuwe installaties standaard Vidalune (Sonarr/Radarr) met Seerr als keuze,
  bestaande servers houden wat ze hebben; in de schermen "Aanvragen" in plaats van "Seerr" waar het niet om Seerr zelf
  gaat (ook de instelling "Ziet Seerr en mag aanvragen" per gebruiker).

- **Bazarr koppelen om ondertitels te verbeteren** (vraag eigenaar 23 nov: hij draait Bazarr; kijkers zouden bv. een
  vertaling met Google Translate moeten kunnen aanvragen "zodat de ondertiteling altijd goed is"; nog niet bouwen tot
  hij het zegt). Kan: Bazarr heeft een API met sleutel en per ondertitel acties (zoeken, synchroniseren met het geluid,
  vertalen, opschonen). Voorstel: Beheer > Koppelingen > Bazarr (zoals Sonarr/Radarr, alleen beheerder), en in het
  ondertitelmenu van de speler (website, telefoon, tv) "Ondertitel verbeteren": opnieuw zoeken, gelijk zetten met het
  geluid, vertalen. Let op: vertalen lost een verkeerde timing niet op (dat doet synchroniseren); synchroniseren leest
  het geluid, op de Athlon minuten; Bazarr schrijft het bestand naast de film, Vidalune moet het daarna oppikken.
  Besluit eigenaar (9 dec): vertalen via Bazarr valt niet onder "geen AI-functies" ("het enige wat bazarr doet is de
  vertaler van google vragen om de ondertiteling te vertalen"); Vidalune vraagt het alleen aan Bazarr. Vertalen mag dus
  mee. Nog niet bouwen tot hij het zegt. Advies (10 dec, eigenaar akkoord): eigen versie 0.20.29, niet in 0.20.28 (groot,
  niet tegen een echte Bazarr te testen; synchroniseren leest het geluid, minuten op de Athlon). Nodig: versie van Bazarr
  van de eigenaar; de API-sleutel komt in Beheer > Koppelingen, niet in compose. Gebouwd in 0.20.29 (zie daar).

- **Trailer in een venster in de app** (vraag eigenaar 22 nov: "trailers [...] in een box op tv laten zien zodat mensen
  [niet] uit de app gaan, want dat kan de app restarten"; nog niet bouwen tot hij het zegt). Nu opent `TrailerButton`
  (`app/src/components/TrailerButton.tsx`) de YouTube-app met `Linking.openURL`; op een Chromecast ruimt Android de
  Vidalune-app dan soms op, dus bij terugkomen start hij opnieuw. De website speelt de trailer al in een venster
  (`youtube-nocookie.com/embed`, `frontend/src/components/TrailerButton.tsx`). Voorstel: hetzelfde in de app (telefoon
  en tv) met `react-native-webview` (native, dus nieuwe APK): venster over de pagina, speelt meteen, Terug of Sluiten
  doet het dicht. Op de tv geen bediening in het venster (YouTube-knoppen zijn met de afstandsbediening lastig): alleen
  kijken en Terug. Risico's: sommige trailers mogen niet ingesloten worden (YouTube-fout 150/153), dan alsnog de
  YouTube-app; de WebView moet een eigen adres als herkomst meesturen, anders weigert YouTube; alleen op de echte
  Chromecast te bevestigen. Mogelijk in 0.20.11 (die verandert de app al).
  Eigenaar (22 nov): "Bouw het maar"; gebouwd in 0.20.11 (zie daar).

- **Ondertitels van OpenSubtitles laden nooit** (eigenaar 17 nov; nog niet bouwen tot hij het zegt). Nog onduidelijk welke
  stap: zoeken (lijst komt niet), ophalen (knop na kiezen), of tonen in de speler ("Ondertitel laden…"). Keten: speler →
  server `/api/media/:id/subtitles/online` → vidalune.com (OpenSubtitles-account in Control Center > Ondertitels) →
  OpenSubtitles; het bestand komt daarna via het directe adres (`/api/online-subtitles/:id.vtt`, staat in `castPath`).
  Gevraagd: wat hij precies ziet (melding/screenshot), `docker logs velyx 2>&1 | grep -i subtit | tail -20`, en de status
  in Control Center > Ondertitels. Eerst meten, dan pas een oorzaak noemen.
  Oorzaak gevonden en opgelost in 0.20.7 (zie daar).

- **Vidalune gebruikt opeens veel processor** (eigenaar 17 nov, `docker stats`: velyx 162 % op de Athlon met 2 cores,
  "terwijl ik nooit problemen heb gehad er mee"; nog niet bouwen tot hij het zegt). Niet op zijn machine gezien.
  Grootste kandidaat (code nagelopen): de intro-/recapherkenning. `DETECTION_VERSION` ging in 0.20.3 naar 5 en in 0.20.4
  naar 6, dus alle afleveringen worden opnieuw bekeken, en sinds 0.20.4 leest hij ook de laatste afleveringen van het
  vorige seizoen helemaal. Die taak houdt zich niet aan het onderhoudsvenster (alleen stoppen bij een scan, of bij
  kijken op een drukke server), FFmpeg draait met `-threads 2` en zonder `nice`, plus de vergelijking in een worker.
  Andere kandidaten: bestanden vooraf klaarzetten (buiten het venster na 15 min stilte), de optimizer, of een FFmpeg die
  blijft hangen. Gevraagd: `docker exec velyx ps -eo pid,pcpu,etime,args --sort=-pcpu | head` en Beheer > Intro's en
  aftiteling (hoeveel nog te doen). Voorstel: herkenning alleen in het onderhoudsvenster (of buiten het venster na een
  stil kwartier, zoals het vooraf klaarzetten), FFmpeg met `nice 19` en 1 thread. Nu al te doen: herkenning tijdelijk
  uit in Beheer > Onderhoud.
  Besluit eigenaar (6 dec): niet bouwen; "dit is eigenlijk een unieke situatie vooral met deze processor, tegenwoordig
  gebruiken mensen een veel betere processor". Niet opnieuw voorstellen voor de Athlon alleen.

- **Bufferen met de grafische encoder, niet met CPU** (eigenaar 17 nov: "Ik zie nergens dat de encoder is aangepast,
  maar zodra ik de encoder op CPU zette had ik geen last van buffers meer"). Niets in de code zet de keuze terug (staat in
  de database, alleen opslaan op Beheer > Afspelen verandert hem, met een regel in het auditlogboek). Vermoedelijke
  oorzaak (code nagelopen, niet op hardware bevestigd): sinds 0.19.77 zet HLS met omzetten `-g 100000` en vertrouwt op
  `-force_key_frames` op de grens (`hlsArgs` in `playback/hls.ts`). Destijds al genoteerd als niet getest met NVENC/VAAPI.
  Negeert de hardware-encoder (na `hwupload`) de afgedwongen keyframes, dan komt er na het eerste beeld geen keyframe
  meer, knipt de muxer geen stukjes en wacht de speler. Met CPU (libx264) werkt het wel, maar dat verklaart ook het
  hoge processorgebruik (omzetten op 2 cores). Gevraagd: welke encoder stond er en welke grafische kaart. Voorstel:
  bij NVENC/VAAPI een vaste GOP gelijk aan een stuk (4 s × fps) naast de afgedwongen keyframes, met een test die de
  stukgrenzen controleert (op hardware te bevestigen).

- **Openen vanaf vidalune.com eindigt soms op het directe adres met 401** (eigenaar 13 nov, screenshot:
  `<id>.media.vidalune.com:32400/sso?ticket=…`, "This page isn't working, HTTP ERROR 401"; nog niet bouwen tot hij het
  zegt). Oorzaak (code nagelopen): `openServer` in `cloud/web/account.js` gaat via de relay als die verbonden is; is de
  tunnel op dat moment even weg (server herstart of bijgewerkt, netwerk hapert), dan valt hij terug op een ticket en
  probeert de adressen uit `/api/servers/:id/open`: eerst de LAN-adressen en het directe adres, dan `url`, dan de relay.
  `reachable()` doet `fetch(..., { mode: 'no-cors' })` en telt elk antwoord als bereikbaar, ook de 401 van de directe
  poort. Die poort is alleen voor media met een token (`direct-https.ts` weigert alles zonder `cast`), dus `/sso` daar
  geeft altijd 401. De app heeft dit niet: `findServer` eist een geldig antwoord van `/api/server/info`.
  Voorstel: (1) de website stuurt nooit naar de LAN-/directe adressen (alleen media), alleen naar `url` of de relay;
  (2) is de relay even niet verbonden, dan een melding "Server is even niet bereikbaar, opnieuw proberen" op
  vidalune.com en een paar seconden opnieuw proberen in plaats van een kale foutpagina; (3) test die faalt op de oude
  code. Leervraag gesteld: waarom telt `no-cors` een 401 als bereikbaar.
  Eigenaar (13 nov): "En na een restart doet hij het weer" (past erbij: de relay is dan weer verbonden); daarna
  "Bouw het maar"; gebouwd in 0.20.6 (zie daar).

- **Snelheid en fouten nagelopen** (eigenaar 12 nov: "Kan je de repo checken voor bugs, errors en oplossingen om de site en
  app sneller aan te laten voelen?"; alleen gelezen, nog niet bouwen tot hij het zegt). Server (batches, indexen, WAL,
  gzip, vaste cache op assets en posters) en Seerr-rijen (pas laden als ze in beeld komen, 10 min bewaard) zijn in orde.
  Gevonden:
  1. App blijft op een traag adres hangen: `reconnectOrder` (`app/src/lib/reconnect.ts`) zet het huidige adres voorop en
     de app zoekt alleen opnieuw als dat adres niet meer antwoordt (`session.tsx`). Wie buitenshuis op het publieke of
     relay-adres uitkwam, blijft daar thuis op zitten (alles via vidalune.com) tot de app opnieuw koppelt. Voorstel: bij
     terugkomen in de app en bij netwerkwissel op de achtergrond de snellere adressen (LAN, direct) proberen en
     overstappen; adressen tegelijk proberen in plaats van na elkaar (nu tot 6 s per adres).
  2. Website via app.vidalune.com: elke poster gaat door de tunnel; de relay weigert boven 64 verzoeken tegelijk per
     server met 503 (`MAX_STREAMS`, `cloud/src/relay.ts`), en `Artwork` (`frontend`) toont na één fout voor altijd het
     tekstvlak. Een koude Home (100+ posters, HTTP/2) of twee kijkers tegelijk kan daar overheen. Niet nagebootst.
     Voorstel: in de rij zetten in plaats van weigeren, en een poster één keer opnieuw proberen.
  3. Openingsscherm staat minstens 0,9 s (+0,45 s vervagen), ook als alles er al is (`SPLASH_MIN_MS`). Voorstel: alleen
     bij de eerste keer openen, niet bij verversen of terugkomen.
  4. Titel openen wacht op het antwoord voor er iets staat. Voorstel: meteen titel, poster en achtergrond uit het
     kaartje tonen (`placeholderData`), en de gegevens al ophalen bij aanwijzen/focus (website) of indrukken (app).
  5. Eerste script 610 kB (182 kB gzip): Instellingen, Aanvragen, Collecties, Genres, Setup en Inloggen zitten erin.
     Voorstel: per pagina laden; hls.js (574 kB) al ophalen zodra de spelerpagina opent.
  6. Posters via de relay structureel sneller: rechtstreeks van het directe adres van de server halen (zoals video), met
     een kort geldig token. Groter werk; eerst 1-5.
  Eigenaar (12 nov): "Maak punt 1 tot 5"; gebouwd in 0.20.5 (zie daar). Punt 6 nog niet.

- **Recapherkenning moet beter** (eigenaar 31 okt: "Oke recap moet ook verbeterd worden"; nog niet bouwen tot hij het zegt).
  Nu (`segments/recap.ts`, `detectSeason` in `detect.ts`): alleen geluid; het begin van de aflevering (tot de intro, of
  hooguit 180 s) wordt vergeleken met de hele audio van de 4 vorige afleveringen van hetzelfde seizoen (`RECAP_SOURCES`);
  losse stukjes van minstens 5 vensters, samengevoegd als ze hooguit 12 s uit elkaar liggen, 12-240 s lang, begin binnen
  120 s. Zwakke plekken (code nagelopen): (1) de eerste aflevering van een seizoen heeft geen bronnen, terwijl die vaak
  het vorige seizoen samenvat; (2) alleen 4 afleveringen terug; (3) bij een stuk met muziek of een verteller eroverheen
  ("Previously on…") past het geluid niet en valt het stuk weg, of de recap breekt in tweeën; (4) begin en einde liggen
  op het laatste herkende stukje, niet op de echte beeldwissel; (5) de titelkaart/stem "Previously on" zelf hoort er niet
  bij als hij na 10 s komt. Voorstel: vorige seizoen meenemen (laatste afleveringen, opgeslagen afdrukken), verder terug
  zoeken, randen met het beeld vastzetten zoals bij de intro, stukjes met beeld vergelijken als het geluid niet past
  (duurder; alleen met beeldanalyse aan), en gaten tussen stukjes ruimer opvullen als er aan beide kanten zekere stukjes
  zijn. Navragen welke punten eerst. Eigenaar (31 okt): "Bouw het maar, alle punten"; gebouwd in 0.20.4 (zie daar).

- **"Subtitle could not be loaded" meteen bij het starten** (eigenaar 29 okt, op 0.20.1: "Als ik een film/serie afspeel dan
  staat er direct subtitle could not be loaded, terwijl hij bezig is met laden"; nog niet bouwen tot hij het zegt).
  Oorzaak (code nagelopen, app `play/[kind]/[id].tsx`): zodra het antwoord van `/playback` er is, kiest de speler de
  ondertitel en haalt hem meteen op. Het directe adres van de server (`mediaEndpoint`) is dan nog niet bekend: `streamFrom`
  probeert de adressen nog. `mediaEndpoint` is `null`, dus de ondertitel gaat via de gewone API, en die loopt via
  vidalune.com, dat ondertitels (net als video) bewust weigert (409). Dus meteen "could not be loaded". Iets later is het
  directe adres er, haalt de speler de ondertitel opnieuw op en komt hij alsnog. `null` betekent nu zowel "nog niet bekend"
  als "geen direct adres". Voorstel: de ondertitel pas ophalen als de stream gekozen is (nog niet bekend = wachten), met een
  test. Leervraag gesteld (de twee betekenissen van `null`). Eigenaar: "Bouw het maar"; gebouwd in 0.20.2.

- **Terug naar het tv-startscherm schuift eerst vanaf boven naar de titel** (eigenaar 29 okt, op 0.20.1: "als ik terug ga
  hij helemaal vanaf boven af komt tot hij bij de plek is waar de desbetreffende film/serie is, dat gaat heel snel maar
  ziet er wel knullig uit"; nog niet bouwen tot hij het zegt). Vermoedelijke oorzaak (code nagelopen, niet op de tv
  bevestigd): bij openen van de detailpagina haalt het native stack-scherm het startscherm uit het venster; bij Terug
  geeft Android de focus eerst aan het eerste kiesbare onderdeel (Afspelen in de hero), `focusRow('hero')` schuift naar
  boven (0), en daarna krijgt de poster de focus terug en schuift het weer omlaag. `TvHome` blijft gemount, dus de positie
  zelf was nog goed. Voorstel: zolang het startscherm niet in beeld is (blur) en tot ~0,8 s na terugkomen (focus) geen
  schuifbeweging bij focuswissels; daarna één keer zonder animatie naar de rij met de focus (die meestal al op zijn
  plek staat, dus niets te zien). Leervraag gesteld: waarom schuift het naar boven terwijl `TvHome` niet opnieuw start.
  Eigenaar: "Bouw het maar"; gebouwd in 0.20.2.

- **0.20.1** (eigenaar 29 okt; "Bouw het maar"; gebouwd, zie Versie 0.20.1):
  1. **Omlaag op het tv-startscherm voelt als twee stappen** ("hij valt tussen de 2 alinea's en gaat dan verder"). Oorzaak
     (code nagelopen): Android's `ScrollView` schuift zelf eerst net genoeg om de nieuwe rij in beeld te krijgen
     (`executeKeyEvent`/`arrowScroll` bij pijltje omlaag, en `ScrollView.requestChildFocus` → eigen `scrollToChild`, ook
     met `scrollsChildToFocus={false}`, want `ReactScrollView.requestChildFocusWithoutScroll` roept de super aan); daarna
     schuift `glideTo` (`TvHome`) naar het midden. Voorstel: op het tv-startscherm geen scrollende lijst meer, maar één
     vlak met de rijen dat met `Animated` (native driver, 420 ms, zelfde bezier) naar `rowScroll` verschuift; Android
     schuift dan niets vooraf. Pagina ziet er hetzelfde uit (eigenaar vroeg dat). `glideTo` (Kotlin) kan dan weg.
     Leervraag gesteld: waarom verschuiven i.p.v. scrollen helpt.
  2. **Schijf van de films/series niet te zien in de app** (eigenaar: Vidalune staat op de SSD, films en series op een
     gekoppelde HDD). De app (Beheer-tab) toont alleen `disk` (datamap = SSD); de server geeft al
     `storage.libraries[].disk` en de website toont die per bibliotheek. Voorstel: app toont onder Opslag de datamap en
     per schijf met media een balk; bibliotheken op dezelfde schijf samen (server geeft het apparaat mee, `stat().dev`),
     ook op de website; waarschuwing bij een bijna volle mediaschijf.
     Eigenaar: geen "HDD"/"SSD" in de namen; de ene balk is de opslag van Vidalune, de andere de bibliotheek (met de
     naam/namen van de bibliotheken op die schijf).
  3. **In app en op tv slecht te zien wat al op de server staat** (website wel). Nu: tv een paars tekstlabel "In
     bibliotheek" dat lijkt op "Aangevraagd" (`discoverTile`/`Poster` in `TvHome`); telefoon een klein vinkje van 22 pt
     zonder schaduw (`DiscoverCard`); geen scheidingslijn boven de catalogusrijen op Home. Eigenaar: "probeer alles gelijk
     te houden, website app en tv". Voorstel: zoals de website: groen rondje met vinkje rechtsboven (met schaduw, op de tv
     groter), statuslabel in de kleur van de status onderaan, niets als het aan te vragen is, scheidingslijn met uitleg
     boven de eerste catalogusrij; overal waar catalogustitels staan (Home, Zoeken, Genres, Vergelijkbaar, Films/Series
     met bron Seerr).

- **Beveiligingsaudit 28 okt** (op verzoek van de eigenaar: "alle gegevens van de gebruikers goed beveiligd en veilig";
  5 zoekers per gebied, alleen lezen, elke vondst daarna in de code nagekeken; alles gebouwd in 0.19.100, zie daar).
  Tests, typechecks, lint en builds slagen. Bevestigd:
  - Hoog: (1) cookie tossing via relay-adressen: een klant met relay laat een slachtoffer `<slug>.vidalune.com/api/…`
    openen (`isNavigation` stuurt `/api/` niet door naar app.vidalune.com, `cloud/src/relay.ts:369`; geen CSP-sandbox
    op relay-antwoorden), zet een `vl_session`-cookie met `Domain=vidalune.com; Path=/api/link` en koppelt zo de server
    van het slachtoffer aan zijn eigen account (of neemt een uitnodiging over). Fix: `__Host-`-cookie, navigatie naar
    elk pad omleiden, sandbox en `Domain=` weghalen op relay-antwoorden; later relay op een eigen domein.
    (2) Windows: `icacls` geeft Users wijzigrechten op `C:\ProgramData\Vidalune` (`installer.nsi:96`) en de tray neemt
    elke sleutel uit `vidalune.env` over (ook `NODE_OPTIONS`, `FFMPEG_PATH`): elke gebruiker van de pc kan code laten
    draaien als wie daarna inlogt (ook een beheerder) en de database lezen. Fix: rechten alleen voor SYSTEM/Administrators
    (+ installerende gebruiker), alleen bekende sleutels uit het env-bestand. (3) De APK (GitHub/vidalune.com) is
    ondertekend met de openbare debugsleutel (`assembleRelease` zonder eigen sleutel, `android.yml:130`): een nep-update
    met dezelfde sleutel leest het account-token. Fix: eigen releasesleutel als secret; eenmalig opnieuw installeren.
  - Middel: (4) oude koppel-met-code-routes (`/api/auth/pair/*`, `/link?code=`, `backend/src/routes/auth.ts:298`)
    hebben de phishing-bescherming van de tv-code niet; de app gebruikt ze sinds 0.19.90 niet meer: weghalen.
    (5) Cast-token vernieuwt zichzelf eindeloos (`POST /api/cast/tv/session`, ook `next` door de hele serie) en blijft
    geldig na uitloggen/wachtwoord wijzigen. Fix: harde einddatum vanaf de eerste cast, token koppelen aan sessies.
    (6) Eén gratis account kan de DNS-zone (200 records) en het Let's Encrypt-quotum opmaken (geen limiet op servers per
    account, certificaat per server onbeperkt opnieuw). (7) Elke kijker kan onbeperkt zware leesrondes starten
    (`/api/cast/ready`, keyframe, ingebouwde ondertitels): NAS plat. Fix: gedeelde wachtrij en limiet per gebruiker.
    (8) `RateLimiter` in de accountservice wist alles na 10.000 sleutels (`cloud/src/app.ts:146`): met veel
    IPv6-adressen onbeperkt wachtwoorden raden. (9) Release-secrets (uploadsleutel, Play-serviceaccount) staan in de
    env van de hele job (`android.yml:33`, ook `DOCKERHUB_TOKEN`). (10) Pakketten: zod (hoog), nodemailer, fast-uri,
    fastify, node-forge.
  - Laag: cast-token in het foutenlogboek (`backend/src/app.ts:476`); URL van Seerr/Sonarr/Radarr wijzigen stuurt de
    opgeslagen sleutel naar het nieuwe adres; Seerr verraadt titels in bibliotheken waar een kijker niet bij kan; 5
    foute wachtwoorden blokkeren het inloggen van een account voor iedereen; aanmelden verraadt of een e-mailadres een
    account heeft; na account verwijderen blijven e-mail in `ceo_events` en IP/adressen bij servers staan; Windows-
    firewall op alle netwerken (`profile=any`); acties niet op commit vastgezet; FFmpeg zonder `-protocol_whitelist`;
    bug 8 (mail uit = onbevestigd beheeradres krijgt rechten).
  - Veilig bevonden: rechten per bibliotheek op alle media-routes, paden/symlinks, FFmpeg-argumenten, direct-HTTPS-poort,
    tokens in secure-store, Cast Connect-routes, XSS/CSP/clickjacking, wachtwoorden (argon2id), sessies, .deb en Docker.


- **App crasht bij Beheer > Bibliotheken** (eigenaar 26 okt, op 0.19.97: "Als iemand de library opent in de app, crashed
  de app"). Oorzaak: `GET /api/libraries` geeft `{ libraries, mediaRoots }`, het scherm (`app/admin/libraries.tsx`)
  verwachtte een lijst en riep `.map` aan op een object. Opgelost in 0.19.98. De andere beheerschermen nagelopen: vorm
  klopt. Op de telefoon te bevestigen.

- **Voortgang van het ophalen van een aanvraag** (wens eigenaar 28 okt: "dat iemand kan zien hoe ver de request is qua
  ophalen, op de website en in de app"; nog niet bouwen tot hij het zegt). Seerr geeft bij een titel
  `mediaInfo.downloadStatus` mee (van Sonarr/Radarr: grootte, wat nog rest, verwachte eindtijd, per aflevering bij een
  serie), alleen als Sonarr/Radarr in Seerr gekoppeld zijn. Voorstel: de server leest dat mee (kort bewaard) en geeft per
  aanvraag `progress` (procent, verwachte eindtijd); Aanvragen op de website en in de app (ook Beheer > Aanvragen) tonen
  een balk "Ophalen 42 % · nog ~20 min", ververst elke ~15 s zolang er iets loopt. Geen voortgang bekend: alleen de
  status zoals nu. Eigenaar: "Samen voegen"; gebouwd in 0.19.98 (zie daar).

- **Cast (acteurs) niet te zien in de telefoon-app** (eigenaar 26 okt: "In de app op mobiel zie je ook niet de cast
  staan", "Ik bedoel de cast van de film of serie"). Filmpagina (`app/src/app/movie/[id].tsx`): alleen een tekstregel
  met 8 namen; seriepagina (`show/[id].tsx`): niets, terwijl de server `cast` meegeeft. Tv en website tonen een rij met
  foto, naam en rol (`TvAbout`, `CastRow`). Eigenaar (26 okt): "Kan je het zoals de Chromecast app doen rechthoekige
  hero, en dan dat je naar rechts kan scrollen". Gebouwd (nog geen versie gekozen): `CastRow`
  (`app/src/components/CastRow.tsx`), staande kaartjes met foto (of initialen), naam en rol, naar rechts te vegen;
  filmpagina onderaan (vervangt de tekstregel), seriepagina onder de afleveringen. Tv ongewijzigd. App 252 tests en
  typecheck slagen; op de telefoon te bekijken.

- **Castbalk onderaan tijdens casten** en **schuiven op de tv te snel** (eigenaar 23 okt): gebouwd in 0.19.94 (zie daar).

- **Lupin seizoen 4 zonder stills en beschrijvingen** (eigenaar 25 okt, screenshot; de plaatjes staan wel op TMDB).
  Oorzaak (code nagelopen): vidalune.com bewaart elk antwoord van TMDB een dag (`TMDB_TTL_MS`, `cloud/src/tmdb.ts`). Het
  seizoen kwam op 23 okt uit; het antwoord voor seizoen 4 is opgehaald toen TMDB nog geen stills/beschrijvingen had, en
  het verversen bij openen (`fresh-metadata.ts`, elk uur) krijgt tot een dag lang dat oude antwoord terug. "Chapter 1"
  komt wel van TMDB; "1 season" is het aantal seizoenen op de server. Voorstel (nog niet bouwen): een seizoen dat minder
  dan ~2 weken geleden begon, of met afleveringen zonder `still_path`/beschrijving, maar een uur bewaren.
  Wens eigenaar (25 okt): "Als iemand de film/serie opent moet hij het toch refreshen, ook al is het binnen dat uur [...]
  zodat iedereen altijd de juiste informatie heeft" (vervangt de drempel van 1 uur uit 0.19.7). Voorstel: bij elk openen
  verversen (pagina opent meteen met wat er is, gelijktijdige verzoeken samen), vidalune.com bewaart antwoorden nog maar
  ~10 minuten (gedeeld tussen servers, onder de TMDB-limiet), en handmatig vernieuwen door de beheerder slaat de cache
  over. Eigenaar: "Ja 10 minuten is beter" (25 okt). Gebouwd in 0.19.95 (zie daar).

- **Stemmen versterken** (wens eigenaar 24 okt: "In de app zit geen voice boost etc dat zou een fijne toevoeging wezen als
  iemand graag wat beter de stemmen wilt horen op tv of op mobiel"; nog niet bouwen tot hij het zegt). Voorstel: in het
  menu van de speler bij Audio "Stemmen": Normaal / Stemmen versterken / Nachtstand (stemmen plus harde geluiden
  zachter). Op de server met FFmpeg (5.1-filters, geen `dialoguenhance`): bij 5.1 het middenkanaal zwaarder bij het
  omzetten naar stereo (`pan`), bij stereo de stemfrequenties iets op (`equalizer`) met `acompressor`; nachtstand
  sterker comprimeren. Werkt zo gelijk op website, app, tv-app en Chromecast. Alleen het geluid wordt omgezet (video
  gekopieerd); een direct afspelend bestand wordt dan omgepakt. Wisselen herstart het geluid op dezelfde plek, zoals een
  ander audiospoor. Keuze bewaard per account. Gevraagd: in 0.19.95, en drie standen of alleen aan/uit.
  Eigenaar (25 okt): bouwen in 0.19.95 (zie daar).

- **Casten kan niet op een iPhone** (eigenaar 23 okt: "Op iPhone is het casten niet mogelijk omdat je via een manifest niet
  de cast icon ziet"). Oorzaak: Google's Cast-SDK voor websites (`cast_sender.js`, `frontend/src/lib/cast.ts`) werkt
  alleen in Chrome op pc/Android; op iOS gebruiken alle browsers WebKit en laadt hij nooit (`supported` blijft false, dus
  geen knop). Ligt niet aan het manifest: in Safari of Chrome op de iPhone is het hetzelfde. De Vidalune-app is alleen
  Android. Opties aan de eigenaar voorgelegd: (1) melding in de speler op iPhone met verwijzing naar de tv-app op Google
  TV; (2) AirPlay-knop in de webspeler op iPhone (Apple TV en tv's met AirPlay, niet Chromecast); (3) iOS-app met
  Google Cast (zelfde Expo-code, `react-native-google-cast` kan iOS; nodig: Apple Developer Program, macOS-builds,
  App Store-beoordeling). Nog niet bouwen tot de eigenaar kiest.
  Besluit eigenaar (5 dec): AirPlay en Apple laten liggen; "ik ben het tot nu toe nog steeds voor mijzelf aan het maken",
  pas bekijken als er meer gebruikers komen.
  Eigenaar (9 dec): een iOS-app kost nu te veel (Apple Developer Program, 100 dollar per jaar) en is "het nu nog niet
  waard voor mij alleen". Niet voorstellen tot er meer gebruikers zijn; iPhone en iPad gebruiken de website.

- **Foutcode 2100 bij wisselen tijdens casten bestaat nog** (eigenaar 22 okt, na 0.19.90: vanuit de app casten, een
  serie afspelen, tijdens het afspelen een andere serie kiezen → "Media control channel status code 2100" in de app).
  Vermoedelijke oorzaak (code nagelopen, nog niet bevestigd met het serverlogboek): de fix van 0.19.85
  (`releaseMovedOn`, `hls.ts`) laat een eigen omzetting pas los als die 20 s niet meer gevraagd is (`MOVED_ON_MS`). Bij
  wisselen tijdens het afspelen vroeg de tv de oude stukjes net nog op, dus houdt de oude omzetting zijn plek, weigert
  de server de nieuwe titel met 503 (conversielimiet, `hlsSource` in `routes/media.ts`) en kan de webspeler hem niet
  laden. De tv-app via Cast Connect kan een laadverzoek niet weigeren (`CastConnect.kt` geeft altijd succes), dus
  waarschijnlijk opende de webspeler (Cast Connect nog niet in de Cast Developer Console gezet?). Voorstel: als de limiet
  bereikt is, eerst de eigen omzettingen van dezelfde gebruiker op hetzelfde apparaat (zelfde IP en User-Agent) loslaten,
  ongeacht hoe kort geleden; een apparaat speelt maar één video. Andere apparaten en kijkers blijven ongemoeid. Test met
  echte FFmpeg die op de huidige code faalt. Navragen: logboek, of beide series omgezet worden, wat de tv toonde.
  Nog niet bouwen tot de eigenaar het zegt. Eigenaar daarna: server en accountservice draaiden nog niet op 0.19.89
  (nu wel bijgewerkt); op de tv valt het casten weg. Na de update komt 2100 nog steeds. "Maximaal tegelijk" staat op
  geen limiet (screenshot eigenaar), dus de 503 van de conversielimiet is NIET de oorzaak; voorstel hierboven vervalt.
  De app toont 2100 als `loadMedia` mislukt (`castFailed` in `play/[kind]/[id].tsx`) en stopt dan de sessie; de tv
  (vermoedelijk de webspeler) weigert dus het laden. Nog onbekend waarom. Kandidaten: de oude omzetting draait nog door
  (tot 3 minuten) en de Athlon is te traag om de nieuwe op tijd te starten (laad-time-out), of een fout in de
  webspeler/server bij de tweede titel. Gevraagd aan de eigenaar: wisselen tussen titels die niet omgezet worden,
  eerst pauzeren en 30 s wachten, en dezelfde test vanaf de website in Chrome met de console open (foutcode).
  Geweigerde verzoeken (4xx/503) staan niet in het serverlogboek; alleen 500-fouten worden gelogd.
  Eigenaar: "zoek het zelf eerst uit". Gevonden (code nagelopen): bij casten krijgt elke titel die niet direct speelt
  HLS (`/api/cast/session` in `routes/media.ts` zet `/remux` om naar `/hls/index.m3u8`), ook als de keyframes van het
  bestand nog niet bekend zijn. De website doet dat bewust niet (`hlsUrl` alleen met `ctx.hls.ready`). Bij gekopieerde
  video (bv. HEVC-MKV, die de Chromecast zelf afspeelt) maakt de server de lijst pas als FFprobe het hele bestand heeft
  gelezen (`readKeyframes`, alle pakketten; tot 20 minuten), op de NAS minuten. De tv wacht zo lang niet, het laden
  mislukt, de app toont 2100 en stopt de sessie. De eerste serie had zijn keyframes al (vooraf klaargezet of eerder
  gespeeld), de tweede nog niet. Niet afhankelijk van wisselen: een titel zonder keyframes casten mislukt altijd.
  Voorstel: (1) `/api/cast/session` zegt of de keyframes nog gelezen worden en start dat meteen (normale prioriteit);
  app en website tonen "Voorbereiden voor de tv…" en laden pas als het klaar is; (2) bij een aflevering meteen de
  keyframes van de volgende aflevering(en) lezen; (3) mislukt het laden toch, een duidelijke melding in plaats van 2100.
  Eigenaar: "Bouw het maar"; gebouwd in 0.19.91 (zie daar).

- **Casten: twee spelers, poster kapot, keuzes vergeten bij hervatten** (gemeld door de eigenaar 20 okt, twee foto's van de
  tv, Peaky Blinders S01E02; nog niet bouwen tot hij het zegt):
  1. Soms verschijnt de eigen Vidalune-speler (balk met streepjes), soms Google's standaardspeler (30 s-knoppen, CC). Te
     onderzoeken: welke app-ID (`920BF057` of nog `CC1AD845`) en vanuit waar (website, app, Google Home/hervatten op de tv)
     gestart werd, en of `<cast-media-player>` nog ergens getekend wordt.
  2. In de eigen speler is de poster linksonder een kapot plaatje (afbeelding laadt niet op de tv).
  3. Bij hervatten van een serie worden ondertitel en audiospoor niet onthouden (ook na 0.19.81 nog te controleren
     welke versie draaide).
  Controleronde 21 okt (op verzoek eigenaar: "Je kan nu alvast beginnen"), op de branch voor 0.19.83:
  - Poster: de directe HTTPS-poort weigerde plaatjes (404 voor `/api/images/...`, `direct-https.ts`), en de tv haalt
    de poster via dat adres. Nu toegestaan met het cast-token (`servesDirect`); de tv laat een poster die niet laadt weg.
  - Keuzes vergeten: website en app namen elke melding van de tv over als keuze en onthielden die, ook de eerste
    direct na het laden (geen ondertitel, of het standaardspoor van de tv). Daarmee werd de voorkeur overschreven.
    Nu telt alleen een wissel na de eerste melding per bestand (`tvChanged`). Daarnaast kreeg de tv bij een titel die
    tijdens het casten opent geen ondertitel mee: de website koos die pas als de eigen video laadde. Nu meteen
    (`pickStartSubtitle`); de cast wacht daarop. Tests falen op de oude code.
  - Twee spelers: eigenaar (21 okt): Google's bediening staat er elke keer, met de eigen speler eronder. Het
    framework tekende zijn eigen bediening over de pagina; nu start de tv met `uiConfig.touchScreenOptimizedApp`
    (`startOptions` in `screen.js`), wat het framework zegt dat de pagina eigen bediening heeft. Niet hier op een
    echte Chromecast te testen; blijft Google's balk staan, dan komt die van Google TV zelf.

- **Google's speler blijft bij casten, ondertitel vergeten** (gemeld door de eigenaar 21 okt, na 0.19.84: "de standaard
  Google player is er nog steeds dat wil ik absoluut niet, hij onthoudt nog steeds niet de ondertiteling omdat hij de
  standaard Google player gegevens pakt"; daarna: "Ik wil echt een Netflix achtige player hebben"). `touchScreenOptimizedApp`
  (0.19.83) helpt niet: volgens de typen zet het alleen het ondoorzichtige scherm uit. Waarschijnlijk tekent Google TV zelf
  een bediening over elke cast-webpagina (`hasMediaControlsOverlay` meldt dat alleen; uitzetten kan niet; Google's
  documentatie was niet bereikbaar). Voorstel: **Cast Connect**, zoals Netflix: casten naar een Google TV met de Vidalune-app
  opent die app (eigen speler uit 0.19.84, ondertitel en audio van het account) in plaats van de webpagina. Nodig: eigenaar
  voegt in de Cast Developer Console bij `920BF057` de Android TV-app `com.vidalune.app` toe; app krijgt
  `play-services-cast-tv` en een Kotlin-ontvanger; website en telefoon zetten `androidReceiverCompatible`. Andere
  Chromecasts houden de webspeler. Eigenaar: "Bouw het maar"; gebouwd in 0.19.85. Ook gemeld (21 okt): "Hij onthoudt
  ook nog steeds niet als ik al een stuk van een film/serie gekeken heb" (meegenomen in 0.19.85).

- **Voorbeeldbeeld bij het spoelen** (vraag eigenaar 20 okt: bij de muis boven de tijdlijn geen beeld; nog niet bouwen
  tot hij het zegt; na zijn tegoed-reset). Server: per bestand kleine plaatjes (bv. elke 10 s, 240 px breed) in
  sprites plus een tijdlijst, met FFmpeg alleen keyframes (`-skip_frame nokey`), als achtergrondtaak in het
  onderhoudsvenster (zoals ondertitels/keyframes vooraf), in de datamap (paar MB per film), endpoint met de gewone
  afspeeltoegang. Website: plaatje met tijd boven de tijdlijn bij muis-over; zonder plaatjes alleen de tijd. Later app
  (slepen) en tv (links/rechts). Schatting: server + website één sessie en één release; app en tv een halve tot hele
  sessie erbij; bibliotheek heeft na een paar nachten overal plaatjes. Hoort bij "Later" punt 6.

- **Vidalune als app op de Chromecast met Google TV** (vraag eigenaar 20 okt: "we hebben de fundering al liggen",
  dus meteen meenemen na 0.19.81; nog niet bouwen tot hij het zegt). Dezelfde Android-app (Expo 57, RN 0.86,
  `expo-video`), geen tweede app. Stappen:
  1. Installeren en starten: Expo-configplugin met `LEANBACK_LAUNCHER`, `android.software.leanback` en touchscreen
     niet verplicht, tv-banner (320×180). De telefoonversie blijft gelijk.
  2. Afspelen met de afstandsbediening: OK, links/rechts (spoelen), omhoog/omlaag (balk en menu), Terug; logica en
     ontwerp zoals de tv-speler van de cast (`cloud/web/cast/remote.js`, goedgekeurde voorbeelden van 0.19.79).
  3. Alle schermen met pijltjes (Home, Films, Series, seriepagina, zoeken, instellingen): zichtbare focus, logisch
     springen, grotere 10-foot-lay-out. Eerst kijken of gewone React Native volstaat of `react-native-tvos` nodig is.
  4. Inloggen met een code: de tv toont een code, bevestigen op telefoon of vidalune.com (nieuw in accountservice
     en app; de oude server-API `/api/auth/pair/*` bestaat nog).
  5. Play Store voor tv: aparte beoordeling (tv-kwaliteitseisen, banner, tv-screenshots); tot dan de APK zelf
     installeren.
  Advies: eerste tv-versie = stap 1 en 2 (Home, titel openen, afspelen), op de eigen Chromecast testen; daarna 3 en 4
  (een à twee versies). Casten vanaf de telefoon blijft zoals het is. Voordeel: de Chromecast speelt veel formaten
  direct, dus minder omzetten op de server.

- **Gekozen audiospoor wordt niet onthouden** (gemeld door de eigenaar 20 okt; gebouwd in 0.19.81): kiest
  een kijker bij een serie met Engels en Italiaans het Engelse spoor, dan start de volgende aflevering weer met het
  standaardspoor. Oorzaak: een gekozen ondertitel wordt bewaard (website `setPrefs` in `chooseSubtitle`, app
  `rememberSubtitle`), een gekozen audiospoor niet: website `selectServerAudio`/`selectNativeAudio` (`Player.tsx`) en app
  `decide` (`app/src/app/play/[kind]/[id].tsx`) zetten alleen het spoor voor deze titel; bij de start telt alleen de
  audiotaal uit de accountinstellingen (`preferredAudioIndex`). Voorstel: de taal van het gekozen spoor onthouden zoals
  bij ondertitels (website en app, ook een keuze op de tv) en bij de volgende titel het spoor in die taal kiezen als het
  er is; anders het standaardspoor. Tests die op de oude code falen.

- **Hoe ver vooruit omzetten instelbaar** (wens eigenaar 19 okt; gebouwd in 0.19.81, met rustig omzetten op Windows): nu vast
  `AHEAD_SECONDS = 120` in `backend/src/playback/hls.ts` (FFmpeg pauzeert met `SIGSTOP` als hij 120 s voor de kijker
  is en gaat verder bij 60 s). Besluit eigenaar: "Geef de beheerder gewoon een veld waar hij zelf de seconden in kan
  typen". Dus onder Beheer > Afspelen een getalveld "Vooruit omzetten (seconden)", standaard 120, met korte uitleg
  (hoger: verder vooruitspoelen gaat meteen en haperingen vallen minder op; lager: minder werk voor niets en meer
  kijkers tegelijk; een snelle server heeft juist minder nodig). Zod met grenzen (bijvoorbeeld 30 tot 3600), alleen
  beheerder, verder gaan blijft op de helft. Geldt voor website, app en tv; Engels en Nederlands; tests.
  Meenemen: **rustig omzetten op Windows**: daar kan FFmpeg niet gepauzeerd worden en zet hij de hele film achter
  elkaar om; oplossing: FFmpeg stoppen als hij ver genoeg voor is en later vanaf die plek opnieuw starten.
  Besluit eigenaar (19 okt): "Je kan windows meenemen in de volgende update": rustig omzetten op Windows hoort bij de
  eerstvolgende versie (bouwen zodra hij die versie laat bouwen).

- **Knop "Seizoenen aanvragen" blijft staan als er niets meer aan te vragen is** (gemeld door de eigenaar 19 okt;
  gebouwd in 0.19.81): bij een serie met één seizoen dat op de server staat, of als alle overige seizoenen al
  aangevraagd zijn, staat de knop er nog. Wens: dan verdwijnt de knop. Oorzaak: de seriepagina (website `ShowDetail.tsx`,
  app `app/src/app/show/[id].tsx`) toont de knop zodra Seerr aan staat en de TMDB-id bekend is; welke seizoenen open zijn
  wordt pas bij het klikken bij Seerr opgehaald (bewuste keuze in 0.19.76, zodat de pagina Seerr niets extra vraagt).
  Voorstel: de server geeft bij de serie mee of er nog seizoenen open zijn (aantal seizoenen volgens de metadata min wat
  hier staat; aangevraagd uit Seerr, kort bewaard), en website en app tonen de knop alleen dan. Test die op de oude code
  faalt (één seizoen hier, alles aangevraagd, wel nog een open seizoen).

- **Kwaliteit kiezen in de speler** (vraag eigenaar 18 okt; nog niet bouwen tot hij het zegt): "Ik bouw vidalune niet
  alleen voor mijzelf"; de Athlon is een uitzondering, dus ontwerpen voor gewone servers (vaak met Intel Quick Sync via
  VAAPI of NVENC). Nu zet de server alleen om op de eigen resolutie (`encodeArgs`); de optimizer heeft 720p/1080p-kopieën.
  Voorstel: stap 1 een keuze Automatisch / Origineel / 1080p / 720p / 480p (schalen + maximale bitrate, kopie van de
  optimizer als die er is, herstart op dezelfde plek; "Automatisch" kiest bij de start op basis van de gemeten
  verbinding, thuis meestal Origineel); beheerder kan een maximum voor kijkers buitenshuis instellen. Stap 2 echte
  adaptieve kwaliteit (meerdere kwaliteiten in één HLS-lijst, de speler wisselt zelf), alleen met een hardware-encoder.
  Besluit eigenaar (18 okt): stap 1 op de website, in de app en op de tv tegelijk ("zet dit in de planning"); bouwen
  pas als hij het zegt.

- **Kopie van de optimizer staat niet in de juiste map** (gemeld door de eigenaar 18 okt; gebouwd in 0.19.80): de kopie
  stond in `<DATA_DIR>/optimized/<bestands-id>/<profiel>.mp4`, niet naast de film. Keuze eigenaar: "In de map waar hij
  het vandaan haalt, dat is logischer". Ook (eigenaar): `:ro` in de voorbeelden is onlogisch naast Opschonen (dat
  bestanden verwijdert); hij had het zelf al weggehaald. Besluit: "Bouw het".

- **Tv-speler volledig te bedienen met de afstandsbediening** (wens eigenaar 18 okt, na het voorbeeld van 0.19.78:
  "ik wil dat de kijker die een Chromecast met een afstandsbediening hem eigenlijk volledig kan bedienen met de
  afstandsbediening en diegene zonder afstandsbediening met de app"; "Eigenlijk zou je de speler over kunnen nemen van de
  website"). Gebouwd in 0.19.79 (fase 1 en 2, zie daar); voorstel aan de eigenaar:
  - Niet de websitepagina zelf op de tv (zwaar voor een Chromecast, gemaakt voor muis en toetsenbord, en het afspelen moet
    bij Google's framework blijven zodat de app als afstandsbediening blijft werken), maar dezelfde functies in een
    tv-bediening voor de pijltjes (10-foot, focus zichtbaar), met de logica van de website hergebruikt.
  - Fase 1 (alleen de tv-speler): OK = afspelen/pauze, links/rechts = spoelen (stap, vasthouden = sneller), omhoog/omlaag =
    balk en menu, menu met ondertitels (uit de meegestuurde lijst, ook uit) en de stijl, Terug sluit het menu. Wat op de tv
    gekozen wordt, gaat via de status van de tv terug naar app en website (sluit aan bij punt 2 van de cast-melding).
  - Fase 2 (server en tv): volgende aflevering met aftellen, intro/recap/aftiteling overslaan, audiospoor kiezen. Nodig: de
    server geeft met het cast-token (alleen voor dat bestand en die gebruiker) de segmenten, de volgende aflevering (met een
    nieuw cast-token) en een stream met een ander audiospoor; de tv laadt zelf de volgende titel, zodat de app het ziet.
  - Ontwerp goedgekeurd (18 okt, vier voorbeelden): balk met poster, titel, voortgang met streepjes voor intro en
    aftiteling, en een knoppenrij (10 s terug, pauze, 10 s vooruit, Ondertitels, Audio, Volgende aflevering), de gekozen
    knop wit en groter; menu rechts met tabbladen Ondertitels/Audio/Stijl; "Intro overslaan" rechtsonder op de hoogte van
    de knoppen (eigenaar: lager, "Dat is perfect"); kaart "Volgende aflevering over 8 s" rechtsonder met "Nu afspelen" en
    "Aftiteling kijken". Online ondertitels zoeken op de tv: misschien later. Eigenaar (18 okt): "Zodra dit goed is, kan je
    het mergen en daarna de zelfde player bouwen voor op de Chromecast" (0.19.78 mergen, dan dit als 0.19.79).
  - Eigenaar (18 okt): heeft zelf een Chromecast met afstandsbediening. Nog te controleren met 0.19.78 erop: of de
    pijltjes van die afstandsbediening bij de tv-pagina aankomen.

- **Casten: speler op de tv niet mooi, ondertitelkeuze vergeten, zwarte randen** (gemeld door de eigenaar 18 okt, twee
  foto's van de tv; punt 1 en 3 gebouwd in 0.19.78, punt 2 wacht op antwoord van de eigenaar):
  1. Wat de tv bij pauze toont (titel, balk, tijden, 30 s-knoppen, CC) is Google's eigen bediening van
     `<cast-media-player>` (`cloud/web/cast/`); daarvan zijn alleen kleuren, lettertype en logo in te stellen (`cast.css`).
     Een eigen uiterlijk kan alleen met een eigen `<video>` (`PlayerManager.setMediaElement`) en eigen bediening erboven.
     De grote typemachineletters "American Hostage" lijken in de aflevering zelf te zitten (nog te bevestigen).
  2. Een ondertitel die op de tv gekozen wordt (CC-knop of Google Home) komt niet terug bij website en app: die luisteren
     niet naar `activeTrackIds` in de status van de tv. De keuze wordt dus niet bewaard en de volgende aflevering of cast
     start met de oude keuze van de telefoon/browser. Website: de beginkeuze uit de voorkeuren gebeurt pas in
     `onLoadedMetadata` van de eigen video (`Player.tsx`); start casten voordat die laadt, dan gaat er geen ondertitel mee
     (nog te controleren). Eerst navragen waar de eigenaar kiest en wanneer het vergeten wordt.
  3. Zwarte randen (bedoeld: het zwarte vlak achter de ondertitels, niet de balken van de film). Komt van de stand
     "Tv-standaard" (standaard aan): die stuurt een half doorzichtige zwarte achtergrond met omlijning
     (`CAST_SUBTITLE_DEFAULTS` in `frontend/src/lib/prefs.ts`, `TV_SUBTITLE_STYLE` in `app/src/lib/subtitleStyle.ts`).
     Nu al uit te zetten: speler > instellingen > Ondertitelstijl op tv: Eigen, Achtergrond: Geen. Voorstel: de
     tv-standaard zonder achtergrond (alleen schaduw of omlijning); besluit eigenaar.
     Eigenaar (18 okt): uitzetten werkt niet; kleur en grootte wel, alleen het vlak blijft. Oorzaak gevonden: de app
     stuurt "geen achtergrond" als `#00000000`; `react-native-google-cast` (`RNGCColor.fromJson`, Android) maakt daar
     het getal 0 van, en 0 betekent bij Google "geen kleur opgegeven" (COLOR_UNSPECIFIED). De tv houdt dan zijn eigen
     zwarte vlak. Oplossing: "geen" als bijna doorzichtig sturen (`#00000001`, alfa 1/255, onzichtbaar) in
     `castTextTrackStyle` (`app/src/lib/cast.ts`, en voor de zekerheid ook `frontend/src/lib/cast.ts`), met test.
     Leeropdracht aan de eigenaar gegeven.
  Voorstel: eigen tv-speler (eigen video en bediening in Vidalune-stijl) plus de ondertitelkeuze van de tv
  terugsturen en bewaren. Eerst een voorbeeld van het tv-scherm laten zien.

- **Ondertitels lopen niet gelijk na verder kijken tijdens een transcode** (gemeld door de eigenaar 18 okt, screenshot:
  HEVC 1080p → H.264, AAC 5.1 → stereo, MKV, externe ondertitel; gebouwd in 0.19.77). Oorzaak,
  nagebootst met echte FFmpeg (23,976 fps): bij omgezette video belooft de afspeellijst stukjes van precies 4 s
  (`gridLayout`), maar FFmpeg knipt ze niet daar. De HLS-muxer knipt pas als er 4 s × stuknummer verstreken is sinds het
  eerste beeld van de run; dat eerste beeld ligt net na de grens (bv. 20,06 s), dus het afgedwongen keyframe op 24,02 s
  telt net niet mee en er wordt geknipt op het volgende gewone keyframe (`-g 48`, 2 s later). Gevolg: elk stukje na het
  eerste bevat beeld van ~2 s later dan de lijst zegt (stuk 1 begint op 6,05 s in plaats van 4). hls.js zet zijn klok
  op het eerste stukje dat hij laadt; komt dat uit een run die eerder begon (verder kijken terwijl de vorige run nog
  bezig is, `segment()` wacht dan op die run), dan loopt de klok ~2 s achter en dus ook de ondertitels (en de
  opgeslagen positie). Voorstel: bij HLS met omzetten alleen keyframes op de grens (`-g` groot, de grens blijft
  afgedwongen) en knippen bij elk keyframe (`-hls_time` klein, zoals bij kopiëren) in `hlsArgs`
  (`backend/src/playback/hls.ts`); nagebootst: stukken beginnen dan op 4,05 / 8,05 / … en 24,02 / 28,03 / ….
  Regressietest met echte FFmpeg: elk stukje begint op zijn plek in de lijst, ook bij een run die halverwege start.

- **Tweede seizoen van een serie niet aan te vragen** (gemeld door de eigenaar 17 okt; gebouwd in 0.19.75):
  staat één seizoen van een serie op de server, dan geldt de hele serie als "in de bibliotheek". De server weigert
  elke aanvraag (`POST /api/seerr/requests`, 409 "Dit staat al in de bibliotheek", `backend/src/routes/seerr.ts`), en
  website (`RequestDetail.tsx`: `canRequest`/`free` met `!d.inLibrary`) en app (`canRequestTitle` in
  `app/src/lib/discover.ts`) zetten alle seizoenen uit. Voorstel: bij een serie per seizoen kijken wat er op de server
  staat (afleveringen met een bestand); alleen die seizoenen dicht, de rest blijft aan te vragen; een film blijft zoals nu.
  Test die op de oude code faalt (server, website, app).

- **Per catalogusrij een verwijzing** (gemeld 15 okt, screenshots van Home en Seerr; gebouwd in 0.19.62): "Ik wil per
  rij een verwijzing hebben want dat maakt het makkelijker voor de kijker".

- **Technische info op de filmpagina is voor de kijker overbodig** (gemeld 15 okt, screenshot; gebouwd in 0.19.61):
  keuze eigenaar: "ingeklapt, maar dan kan iedereen het nog wel gewoon zien".

- **HDR wordt niet omgezet naar SDR** (gevonden 11 okt bij een 4K-HDR-optimalisatie van de eigenaar; nog
  niet bouwen): `optimization.ts` en `transcode.ts` schalen alleen; zonder tonemapping ziet een H.264-kopie
  of live conversie van een HDR-bron er op gewone schermen grauw en flets uit. Oplossing: bij HDR-bron
  (bt2020/PQ/HLG) tonemappen (software `zscale`+`tonemap`, of op de GPU, bijvoorbeeld `tonemap_vaapi` /
  `vpp_qsv`), met test op een korte HDR-fixture. De eigenaar zoekt nieuwe serverhardware; Intel met Quick
  Sync maakt dit en de conversies veel sneller.

- **Titel kiezen onder Beheer > Optimalisatie is omslachtig** (gemeld 11 okt, screenshot; gebouwd in 0.19.58, zonder posters in de wachtrij):
  eerst typen en dan de titel nog eens uit een dropdown kiezen. Wens: geen dropdown, maar de zoekresultaten
  als kaartjes met poster (metadata) en titel/jaar; klikken kiest de titel. Hergebruik `quickItems`
  (`frontend/src/lib/search.ts`) en `Artwork`, net als `QuickSearch`. Ook de wachtrijregels kunnen de poster
  tonen. Bespreken als leeropdracht voor de eigenaar.

- **Kwaliteitsoptimizer: plek en snelheid** (gemeld 8 okt; besloten en gebouwd in 0.19.42).
  1. De bediening (`OptimizationControls`) staat onderaan de film- en afleveringspagina's en blijft daar.
     Daarnaast komt een beheerpagina met wachtrij, zodat de beheerder kan volgen wat bezig is, wat wacht en
     waarom iets mislukt is.
  2. Het maken van een kopie duurde te lang (`-threads 1`, `veryfast`, volledige pauze zodra iemand kijkt).
     Besloten: alle kernen (maximaal vier), een snellere x264-preset, en alleen pauzeren als de server
     druk is; de CPU-prioriteit blijft ongewijzigd (nice 10).

- **Videostreams via FlareSolverr en traag afspelen** (gemeld 7 okt):
  de websiteplayer gebruikte hetzelfde origin als de website, waardoor `app.vidalune.com` alle
  videobytes kon doorgeven. Een eerste poging om de handmatig ingestelde Server-URL en relay als
  alternatieve mediahosts te gebruiken is teruggedraaid: de beheerder moet geen domein hoeven in te
  vullen en dit ontdekte of provisionde geen directe HTTPS-verbinding.
  Besluit 7 okt: iedere gekoppelde server krijgt automatisch een eigen direct HTTPS-adres. De
  beheerder hoeft geen domein te registreren of in te vullen; buitenshuis volstaat één bereikbare
  TCP-poort. `app.vidalune.com` blijft voor aanmelden, serverkeuze en bediening; videobytes,
  byte-ranges en HLS gaan rechtstreeks naar de server, nooit via de accountsite of cloudrelay.
  Detecteer en toon op de achtergrond of DNS, certificaat en poort bereikbaar zijn. Bij NAT helpt
  De beheerder stelt de routerportforwarding handmatig in op de publieke TCP-poort die in Vidalune is opgegeven.
  Toon een duidelijke diagnose bij CGNAT, dubbele NAT, ontbrekende poortmapping of TLS-fouten.

- **Voortgang wordt niet bewaard bij casten** (gemeld 2 okt; app-deel gebouwd in 0.19.11). Oorzaak: de server
  bewaart de voortgang niet zelf; de speler op de telefoon/in de browser stuurt elke 10 s de positie van
  de tv door (`frontend/src/pages/Player.tsx`, `castSaved`; app: `save` in `app/src/app/play/[kind]/[id].tsx`).
  Dat stopt als de speler gesloten wordt, de telefoon op slot gaat of de app naar de achtergrond gaat,
  of als het casten op de tv zelf wordt gestopt. Bij de eigenaar: gecast vanuit de **app**, die daarna
  op de achtergrond stond (Android pauzeert dan de JavaScript-timers, dus er wordt niets doorgestuurd).
  Voorstel: nu de snelle verbetering (bij terugkomen in de app en bij het einde van de cast-sessie de
  positie van de tv ophalen en bewaren), echt opgelost met de eigen cast-speler.
  Oplossingen: snel = de app blijft op de achtergrond doorsturen en bewaart altijd de laatste positie bij
  het stoppen; goed = de eigen cast-speler (zie Ideeën) meldt zelf de voortgang aan de server.

- **Tv toont geen goede lengte bij casten** (gemeld 2 okt, foto: "0:02 … 0:06"). Oorzaak: een omgepakt
  bestand (bv. MKV) gaat als doorlopende fragmented MP4 (`frag_keyframe+empty_moov`, `remux.ts`) naar de
  tv; Google's standaardspeler kent dan de lengte niet en toont alleen wat binnen is (website en app
  sturen `streamDuration`/`duration` wel mee, maar die gebruikt hij niet). Oplossingen: HLS (VOD-lijst met
  alle stukken) naar de Chromecast (zonder $5), of de eigen cast-speler. In 0.19.12 wordt HLS VOD
  gebruikt voor remux/transcode-casts; de echte duurweergave en opstarttijd moeten nog op een Chromecast
  en op de trage NAS-hardware worden bevestigd.

- **Ingebouwde ondertitels sneller uitpakken** (`EmbeddedSubtitleExtractor` in
  `backend/src/services/subtitles.ts`). Ze worden pas bij het kiezen uitgepakt, en FFmpeg leest
  daarvoor het **hele** bestand. Op een NAS met een trage CPU duurt dat minuten (en na 10 minuten
  wordt het afgebroken), terwijl de film ook nog van dezelfde schijf moet streamen. Verbetering:
  - alle tekstondertitels van een bestand in **één** leesronde uitpakken (één keer lezen voor alle talen);
  - dat vooraf op de achtergrond doen (lage prioriteit, na de scan of bij de start van het afspelen);
  - in de speler "Ondertitel laden…" tonen, en een melding als het mislukt.
  - Gemeld door de eigenaar (11 okt): ondertitels verschijnen merkbaar later en nergens is te zien dat er
    iets laadt. Oorzaak bevestigd in de code: de website laadt de ondertitel via een `<track>`-element
    (`Player.tsx`) zonder laad- of foutstatus, en de server leest voor een ingebouwde ondertitel eerst het
    hele bestand (27 GB over de NAS duurt minuten; de optimizer stond uit). Vooraf uitpakken en één
    leesronde per bestand gebouwd in 0.19.49 (zie daar); de laad-/foutmelding in de speler nog niet.
- **HLS en ondertitels**: gecontroleerd, geen fout gevonden. Ondertitels zijn losse WebVTT-bestanden;
  de HLS-tijdlijn (`-copyts -start_at_zero`) en de uitgepakte ondertitels beginnen allebei bij het
  begin van het bestand, en de live stream verschuift de ondertitels met `?offset=`.
  Later (bij HLS in de app en op de Chromecast): ondertitels ook in de HLS-playlist opnemen.

- **Bibliotheekmappen kiezen en scannen gaat fout** (meldingen 4 okt; screenshots bij de planning):
  - Update 5 okt: toegevoegd/gewijzigd worden filesystem-rootpaden nu geweigerd, ook een al opgeslagen rootbibliotheek wordt bij het scannen tegengehouden, en overlap wordt op opgeloste paden gecontroleerd. Pure padtests staan apart in `backend/test/paths.test.ts`; test de bestaande bibliotheek en mapkiezer nog op Docker en `.deb` voordat dit punt dicht kan.
  - Bij het toevoegen van een bibliotheek verschijnt soms de melding dat de gekozen map overlapt met een bestaande bibliotheek (bijvoorbeeld `TV Shows (Anime)`), waardoor een extra bibliotheek niet kan worden toegevoegd. Onderzoek de overlapcontrole: vergelijk genormaliseerde containerpaden correct, blokkeer alleen echte overlappende paden en geef een duidelijke melding met de betreffende paden.
  - De mapkiezer toont bij het openen van `/media/movies` geen submappen. Controleer de mapnavigatie, het padveld en de server-side directory-listing; de gebruiker moet mappen kunnen openen en selecteren die binnen de container toegankelijk zijn.
  - Een bestaande bibliotheek `Movies` lijkt op `/` te staan. Een scan heeft daardoor bestanden uit de Vidalune-appomgeving, waaronder `node_modules`, als media behandeld. De scan meldde **1.492 bestanden, 1.492 toegevoegd, 0 verwijderd en 1.464 mislukt**; FFprobe meldt dat veel bestanden niet geanalyseerd kunnen worden. Controleer waarom de bibliotheek op `/` staat en voorkom dat een bibliotheek per ongeluk de volledige container/root scant. Valideer en toon het ingestelde pad vóór een scan, geef een waarschuwing voor brede/rootpaden en wijzig bestaande bibliotheekpaden niet stilzwijgend. Controleer ook dat de Docker-mediapaden overeenkomen met de werkelijk gemounte mappen (standaard bijvoorbeeld `/media/movies` en `/media/tv`). Voeg regressietests toe voor padnormalisatie, overlapcontrole, mapnavigatie en het weigeren/waarschuwen bij onbedoelde root-scans.
  - Test na de fix met een lege map, mappen met submappen, twee afzonderlijke bibliotheken en een bestaande bibliotheek; controleer dat alleen echte mediabestanden worden gescand en dat ongeldige bestanden niet als films/afleveringen worden toegevoegd.

- **APT-repository geeft 404 bij `apt update`** (melding 4 okt):
  - Oorzaak bevestigd 5 okt: `packaging/apt/vidalune.sources` gebruikt `Suites: ./`, dus APT vraagt letterlijk `/apt/./InRelease`, `/apt/./Release` en `/apt/./Packages.gz`. De cloud-route `/apt/:file` ving die paden niet op; met `curl --path-as-is` waren ze alle drie 404.
  - Lokaal aangepast in `cloud/src/app.ts`: de APT-route accepteert nu alleen een bestandsnaam met optioneel het `./`-prefix. De installatieroutetest dekt deze exacte URL's af en slaagt. De live server geeft nog 404 totdat de nieuwe cloud-image is uitgerold.
  - Nog vereist vóór sluiten: na uitrollen vanaf een schone Debian-installatie `apt update` uitvoeren en amd64- en arm64-installatie/upgrades testen. De ondertekening en APT-controles blijven ingeschakeld.

- **Terugkerende stream-bug: na opnieuw starten blijft de speler laden** (gemeld 4 okt; eerdere fixes hebben het probleem niet blijvend opgelost): de eerste stream start normaal. Na afsluiten en opnieuw starten speelt de video wel af, maar blijft de laadstatus actief. Na een time-out verschijnt een melding dat het te lang duurt; handmatig opnieuw laden herstelt het afspelen. Dit is een terugkerende bug: voeg niet simpelweg nog een tijdelijke workaround toe. Onderzoek eerst de eerdere implementaties/fixes, bepaal waarom ze het probleem niet duurzaam oplossen en traceer de volledige levenscyclus van de stream.
  - Update 5 okt: de fixes in 0.18.1 en 0.19.2 en de huidige player-/remuxlevenscyclus zijn nagekeken. Sluiten unmount de speler en sluit het HTTP-verzoek; de remuxengine stopt dan FFmpeg. De onderliggende oorzaak van de tweede-startspinner is niet vastgesteld en de bug is niet opgelost; echte eerste/tweede start plus handmatig herladen blijft nodig voor diagnose.
  - Update 5 okt: de spinner gebruikt nu `requestVideoFrameCallback` om daadwerkelijk gepresenteerde frames te herkennen, met `currentTime`-polling als fallback. Een regressietest doorloopt twee Player-mount/unmount-cycli en simuleert gerenderde frames terwijl `currentTime` stilstaat; ook de HLS-fallbacktest slaagt. Bevestig op de installatie van de eigenaar nog steeds de oorspronkelijke herstartreproductie en meerdere volledige kijkcycli voordat dit punt dichtgaat.
  - Reproduceer met exact deze stappen en log player-status, stream-/sessie-ID, URL, requests en events bij eerste start, afsluiten, tweede start, time-out en handmatig herladen.
  - Controleer cleanup bij afsluiten: timers, event listeners, fetch/abort-controllers, MediaSource/SourceBuffer en eventuele HLS-instance. Controleer ook race conditions en oude callbacks die status of fouten van een vorige sessie kunnen terugschrijven.
  - Vergelijk de succesvolle eerste start, mislukte tweede start en succesvolle herlaadactie in browserconsole en Network-tab. Controleer manifest-/segmentverzoeken, HTTP-statussen, time-outs, player-events en of dezelfde URL/sessie onbedoeld wordt hergebruikt.
  - Zoek de **onderliggende oorzaak** en leg vast waarom eerdere fixes niet afdoende waren. Maak daarna één gerichte structurele fix; maskeer het probleem niet door alleen de laadindicator of time-outmelding aan te passen.
  - Voeg regressietests toe voor herhaald starten → afsluiten → opnieuw starten, ook meerdere cycli achter elkaar en verschillende titels/streamtypen. Verifieer dat de laadstatus stopt zodra afspelen echt loopt, fouten correct worden afgehandeld en audio, ondertitels en voortgang blijven werken.
  - Accepteer de fix pas nadat de oorspronkelijke reproduceerstappen herhaaldelijk slagen zonder handmatig herladen. Test op zwakke hardware waar relevant.

- **Verversen verdelen over dag en nacht** (nog te bouwen: het nachtelijke venster; tijdvenster in te stellen, bijvoorbeeld 02:00–06:00):
  - **'s Nachts, binnen het venster:** de grote verversingsronde van alle metadata (bibliotheek én
    catalogus- en Seerr-rijen), plus het zware achtergrondwerk (zie hieronder).
  - **Overdag, bij aanklikken (besluit van de eigenaar; gebouwd in 0.19.7):** opent iemand een film of serie
    (detailpagina op de website of in de app), dan wordt de nieuwste metadata van díe titel
    opgehaald, in de bibliotheek of niet, zodat de kijker altijd verse gegevens ziet. Overdag geen
    grote ronde. Uitwerking:
    - de pagina opent meteen met wat er al is; verversen gebeurt op de achtergrond en de pagina
      werkt zichzelf bij als er nieuwe gegevens zijn;
    - drempel van **1 uur** (goedgekeurd door de eigenaar): wie de titel binnen een uur na de laatste
      verversing opent, krijgt dezelfde (opgeslagen) gegevens zonder nieuw TMDB-verzoek; opent iemand
      hem na dat uur, dan wordt bij TMDB gekeken of er nieuwe gegevens zijn. Gelijktijdige verzoeken
      voor dezelfde titel samenvoegen tot één;
    - bij een serie ook de seizoenen en afleveringen (die op de server staan);
    - binnen de TMDB-limiet; mislukt het (TMDB plat, geen sleutel), dan blijven de oude gegevens staan;
  - **Altijd, direct:** gewone updates na een wijziging, zoals een nieuwe serie, film of aflevering
    die is binnengehaald (bijvoorbeeld via Seerr), of een vervangen bestand. Die worden meteen
    toegevoegd en herkend, ook binnen het nachtelijke venster en overdag.
  - **Zwaar achtergrondwerk, ook 's nachts:** intro-, recap- en aftitelingdetectie, ondertitels
    vooraf uitpakken, keyframes vooraf uitzoeken (zie hieronder), analyses en opruimen.
  - **Besluit eigenaar (11 okt):** zoveel mogelijk werk binnen het tijdvak dat de beheerder instelt.
    Alleen wat een kijker of een wijziging direct nodig heeft (nieuw/vervangen bestand, verversen bij
    aanklikken, afspelen zelf) gebeurt erbuiten.
  - **Keyframes vooraf uitzoeken en bewaren** (besproken 11 okt, nog niet bouwen): na spoelen vraagt de
    speler `/api/media/:id/keyframe`; `seekLanding` (`backend/src/playback/remux.ts`) start daarvoor
    FFmpeg met een time-out van 15 s en valt daarna terug op het doel, waardoor ondertitels en voortgang
    een paar seconden verschoven lopen. Op trage hardware (NAS in slaapstand, scan of optimalisatie
    tegelijk) gebeurt dat vaker. Besluit: de time-out niet verhogen (de kijker wacht dan langer op de
    spinner), maar de keyframes per bestand binnen het tijdvak uitzoeken (zoals `readKeyframes` in
    `hls.ts`) en bewaren; ze veranderen niet zolang het bestand gelijk blijft. Bij spoelen dan het
    keyframe uit de opslag nemen. Bij een lege opslag én een time-out eerlijk `exact: false` teruggeven,
    zodat de speler weet dat de offset een gok is, in plaats van stil het doel. De offset niet achteraf
    corrigeren: die zit in de ondertitel-URL's, dus de tracks zouden herladen en de voortgang verspringen.
    Let op: MPEG-TS heeft geen index, dus uitzoeken leest het hele bestand; daarom alleen binnen het
    tijdvak. Helpt ook de HLS-opstarttijd (zie 0.19.12).
  - **Geplande taken onder Beheer** (voorstel eigenaar 11 okt, nog niet bouwen): periodiek werk staat nu
    verspreid (scan in `scan-manager.ts`, back-up in `backup-scheduler.ts`, detectiesync, vertalingen en
    opruimen als losse timers in `backend/src/index.ts`). Eén pagina **Beheer > Geplande taken** met per
    taak aan/uit, schema, laatste uitvoering en resultaat, volgende uitvoering en "Nu uitvoeren".
    - Planner binnen de backend, geen systeem-cron: de Docker-container heeft geen cron en het werk moet
      weten of er gekeken wordt. Eén taak tegelijk (twee cores); zware taken pauzeren als iemand kijkt.
    - Eén model, twee weergaven op dezelfde pagina. **Eenvoudig:** één onderhoudsvenster (instelbaar,
      bijvoorbeeld 02:00–06:00) en per taak aan/uit. **Geavanceerd** (schakelaar, alleen weergave): per
      taak een eigen schema of cron-expressie, met uitleg in gewone taal en de volgende uitvoering eronder,
      Zod-validatie op de server en een waarschuwing bij overlappende zware taken.
    - Terug naar eenvoudig: een eigen schema blijft gelden en wordt nooit stil gewist; de eenvoudige
      weergave toont bij die taak duidelijk "Eigen schema: …" met een link naar geavanceerd en een knop
      "terug naar het venster".
    - Na het venster (aanvulling eigenaar 11 okt): ook nieuwe taken oppakken zolang de server stil is.
      Instelling "Ook buiten het venster werken als de server stil is", standaard aan; de uitleg noemt
      waarom iemand hem uitzet (stroomprijs, slapende NAS-schijven, geluid). Buiten het venster pas
      (verder)gaan na bijvoorbeeld 15 minuten zonder kijkers, zodat een korte stream (trailer) de taak
      niet steeds laat stoppen en starten.
    - Opent iemand een stream, dan stopt de taak op een veilig punt en gaat later verder (binnen het
      venster zodra het weer stil is, anders na de wachttijd of in het volgende venster). Nooit verwerkte
      gegevens verliezen: elke taak bewaart na elk afgerond stuk (bestand, segment) een opslagpunt, zoals
      de optimizer sinds 0.19.45; niet urenlang pauzeren met SIGSTOP (een herstart of update gooit dat
      werk weg). Uitzondering: een afgebroken back-up begint de volgende keer opnieuw (klein werk).
    - Niet uit te zetten en niet getoond: onzichtbaar onderhoud zoals certificaatvernieuwing en het
      opruimen van sessies.
    - "Iemand kijkt" is nu `streams.active()` (`backend/src/services/streams.ts`): in de laatste 60 s
      (`ACTIVE_MS`) een streamverzoek (`touch`) of voortgangsupdate (`progress`). Een spelende cast telt
      mee (de tv haalt zelf bytes op en de telefoon/browser slaat elke 10 s op), net als een kijker
      buitenshuis. Een gepauzeerde film of cast telt na ongeveer een minuut niet meer: binnen het venster
      kan dan een taak starten; bewust beslissen of dat zo moet blijven.
    - Bestaande instellingen (scaninterval, back-upschema) ongewijzigd overnemen bij de upgrade; Drizzle-
      migratie, alleen beheerder, Engels en Nederlands, tests voor planner, venstereinde en migratie.
  - Rustig uitvoeren (lage prioriteit, TMDB-limiet), stoppen aan het einde van het venster en de
    volgende nacht verder waar hij was. Handmatig starten kan altijd.
  - Past bij het onderhoudsvenster van punt 3 hieronder (prestaties).

- **SEO van vidalune.com moet echt heel goed** (Vidalune moet op Google te vinden zijn). De eerste
  technische basis staat; inhoud en verdere verrijking ontbreken nog:
  - Update 6 okt: `robots.txt` en `sitemap.xml` zijn toegevoegd. De sitemap bevat alleen home en installeren in NL/EN met `hreflang`; account-shell, app en relay-hosts worden uitgesloten. Home en installeren hebben canonicals, `hreflang` en unieke descriptions. Android-downloads zijn bewust geen sitemap-pagina.
  - Nog open: Open Graph/Twitter-afbeelding;
  - snelle laadtijd en goede Core Web Vitals (afbeeldingen met maten, geen blokkerende scripts);
  - goede koppen (één `h1`) en alt-teksten; meer inhoud: pagina's per functie, FAQ en handleidingen
    (zoekwoorden als "eigen mediaserver", "films en series zelf hosten", "media server NAS");
  - na livegang: vidalune.com aanmelden bij Google Search Console met de sitemap (moet de eigenaar doen).
  - Regel blijft: geen andere mediaservers of streamingdiensten noemen in de teksten.

- **Volledige wiki/handleiding** (help.vidalune.com of vidalune.com/docs), zodat mensen de eigenaar
  nooit hoeven te vragen: aan de slag (Docker, .deb, NAS), bibliotheken en mapnamen, metadata en
  herkenning, afspelen en transcoding, ondertitels, app en Chromecast, toegang op afstand, gebruikers en
  uitnodigingen, Vidalune-account, Seerr, back-ups, updates, prestaties, probleemoplossing per
  foutmelding, FAQ. Zoekfunctie, NL en EN, screenshots; foutmeldingen in de app linken naar de juiste
  pagina. Telt mee voor SEO. Bijhouden bij elke release.

## Ideeën (nog niet besloten)

- **Thema's en eigen thema's** (vraag eigenaar 2 dec; open source eerst niet: verdienmodel rond vidalune.com). Advies:
  thema's alleen als gegevens (kleuren, logo, hoeken, gloed; JSON met Zod), nooit eigen CSS of code. Eerste versie:
  een paar vaste thema's plus een eigen thema met één accentkleur waaruit de rest wordt afgeleid, met contrastcontrole;
  de beheerder kiest per server, eventueel kijkers uit wat hij toestaat. Website (CSS-variabelen), telefoon en tv
  (`palette.ts` tijdens het draaien lezen, grootste werk) en de cast-speler. Licht thema later (veel meer werk).
  Nog niet bouwen tot de eigenaar het zegt.
- **Beheer in de app** (vraag eigenaar 26 okt: "Hoe moeilijk is het om een beheerder tab te maken in de app voor iemand
  die alleen beheerder is"). Nagelopen: de app kent de rol al (`role` in `lib/types.ts`), en de beheer-API's van de
  server (`/api/admin/*`, alleen beheerder) werken met hetzelfde Bearer-token, ook buitenshuis via vidalune.com. Er is
  dus geen serverwerk nodig; het werk zit in de schermen (de website heeft ~20 beheerpagina's). Voorstel in stappen:
  (1) tab Beheer alleen voor beheerders, alleen bekijken: Dashboard (status, wie kijkt nu), Activiteit, Meldingen; (2)
  veelgebruikte acties: bibliotheek scannen, optimalisatie stoppen/hervatten, aanvragen goedkeuren, gebruiker
  toegang geven of blokkeren; (3) de rest (instellingen) blijft op de website. Nu al mogelijk: app.vidalune.com in de
  browser van de telefoon. Nog niet bouwen tot de eigenaar het zegt.
  Eigenaar (26 okt): "het is naar mijn mening beter en sneller om alles in 1 plek te hebben" (dus wel in de app).
  Keuze eigenaar: stap 1 en 2 samen ("optie 1.b is toch wel meteen aardig volledig"). Gebouwd in 0.19.97 (zie daar).

- **Vidalune-server voor Windows** (idee eigenaar 17 okt; gebouwd in 0.19.74, zie daar): een installer (`.exe`) die de server op een
  Windows-pc draait, net als Docker en `.deb`. Bevindingen: de server is Node met FFmpeg, SQLite (`better-sqlite3`) en
  argon2 (`@node-rs/argon2`); beide hebben kant-en-klare Windows-builds en de code kreeg in 0.19.44 al Windows-padfixes.
  Voorstel: Node-runtime, server, website en `ffmpeg.exe` in één installer (bijvoorbeeld Inno Setup, gebouwd in GitHub
  Actions op `windows-latest`, met eigen release-asset), de server gestart door het icoonprogramma (zie
  hieronder; eerst als Windows-dienst bedacht), data in `C:\ProgramData\Vidalune`, een snelkoppeling "Vidalune openen" naar `http://localhost:<poort>` en
  een firewallregel bij installatie. Updates: de installer opnieuw draaien (later een melding in Beheer). Aandachtspunten:
  VAAPI bestaat alleen op Linux (op Windows NVENC werkt al; Intel Quick Sync `h264_qsv` en AMD `h264_amf` toe te voegen),
  `SIGSTOP`/`SIGCONT` (pauzeren van FFmpeg in `hls.ts` en `optimization.ts`) werkt niet op Windows (optimizer slaat het al
  over; HLS loopt dan gewoon door), de mapkiezer moet stationsletters tonen, en de installer is niet ondertekend (Windows
  SmartScreen waarschuwt tot er een codesigningcertificaat is).
  - Keuze eigenaar (17 okt): "Het moet in de achtergrond kunnen draaien, dus rechtsonder een icon hebben dat geopend kan
    worden bijvoorbeeld naar de website om alles aan te passen". Dus: draaien op de achtergrond met een icoon in het
    systeemvak: een klein programma (C#/.NET, `NotifyIcon`) dat via `http://localhost:<poort>/api/health` de status
    toont (groen/grijs), met "Vidalune openen" (browser), "Herstarten" en "Logboek openen".
  - Aanvulling eigenaar (17 okt): "Als iemand de icon weghaalt dus uitzetten moet de achtergrond taak ook stoppen dat is
    logisch". Dus: "Vidalune afsluiten" in het icoonmenu stopt de dienst en sluit het icoon (met een vraag als er iemand
    kijkt). Bij aanmelden starten beide weer.
  - Aanvulling eigenaar (17 okt): "Als iemand het icon stopzet via taakbeheer moet de server ook stoppen". Daarmee geen
    Windows-dienst: het icoonprogramma start de server zelf als kindproces in een Windows Job Object met
    `KILL_ON_JOB_CLOSE`, zodat Windows de server (en FFmpeg) stopt hoe het icoon ook eindigt (afsluiten, Taakbeheer,
    vastlopen, afmelden). Start bij aanmelden (Opstarten-map/`Run`-sleutel), geen beheerdersrechten nodig voor
    starten/stoppen. Gevolg (aan de eigenaar uitgelegd): na een herstart draait de server pas als iemand zich aanmeldt.
- **Rollen beheren op de website** (idee eigenaar 11 okt, nog niet bouwen): in het CEO-paneel een
  bestaand account een rol geven of afnemen (bijvoorbeeld beheerder, CEO) in plaats van via
  `ADMIN_EMAILS`/`CEO_EMAILS`.
  - Rol opslaan bij het account (id) in de database, niet bij een e-mailadres: dan kan niemand rechten
    claimen door zich met een adres aan te melden (lost bug 8 uit de audit structureel op).
  - De env-variabelen alleen nog als noodsleutel/eerste CEO bij een lege database; bij de upgrade de
    huidige adressen eenmalig als rol overnemen (Drizzle-migratie), bestaande toegang blijft gelijk.
  - Alleen een CEO kan rollen wijzigen; de laatste CEO kan zichzelf niet degraderen (buitensluiten).
  - Elke wijziging in de auditlog (wie, wat, wanneer); Zod-validatie en autorisatie; tests.
  - Liefst samen met e-mailverificatie, zodat een rol alleen naar een geverifieerd account gaat.

- **Eigen cast-speler (Custom Web Receiver)** — wens van de eigenaar (2 okt), **nog niet bouwen** (hij
  test eerst). Moet een **volledige speler** zijn: alles wat mensen op de website en in de app gebruiken.
  Dus onder meer Vidalune-uitstraling met laadscherm (achtergrond, titel), eigen bediening/voortgang,
  audio- en ondertitelkeuze, ondertitels met de eigen stijlinstellingen (ook OpenSubtitles), intro/recap/
  aftiteling overslaan, volgende aflevering met aftellen, hervatten, duidelijke foutmeldingen, en later
  HLS/adaptieve kwaliteit. Nu: Google's Default Media Receiver (`CC1AD845`) in `frontend/src/lib/cast.ts`
  en `app/app.json`. Nodig: de eigenaar registreert in de Google Cast SDK Developer Console (eenmalig
  $5), krijgt een app-ID en zet test-Chromecasts (serienummer) erin tot publicatie; de speler komt op
  HTTPS, bijvoorbeeld `vidalune.com/cast`; website en app gebruiken dan dat app-ID.
  - Foto's van de eigenaar (2 okt): de tv toonde Google's standaardscherm en monospace-ondertitels op
    zwarte blokken omdat Vidalune geen `TextTrackStyle` meestuurde. In 0.19.12 sturen website en app de
    opgeslagen grootte, kleur, achtergrond en rand/schaduw mee. Controleer de weergave op een echte tv.

- **Ondertitels als plaatjes** (PGS van Blu-ray, VobSub van dvd): nu niet getoond. Mogelijk: inbranden
  in het beeld tijdens het omzetten (transcoding), of omzetten naar tekst.
- **Community**: vaste Discord-kanalen voor bugs, wensen en aankondigingen; bij elke grote update een
  korte post met screenshots (ook op Reddit). Meldingen van gebruikers komen in deze planning.

## Later (in deze volgorde, tenzij de eigenaar anders zegt)

1. **TMDB via vidalune.com, met terugval** (gevraagd door de eigenaar 14 okt: "zodat iedereen er gebruik van kan
   maken"; uitgelegd, wacht op "bouw het"). Besluit eigenaar (14 okt): "iedereen moet gewoon gebruik kunnen maken
   van de metadata": standaard via vidalune.com voor elke gekoppelde server, zonder eigen sleutel; een eigen
   sleutel blijft optioneel. Eigenaar (14 okt): verdient er nu geen geld aan, dus de gratis (niet-commerciële)
   TMDB-API volstaat; opnieuw bekijken zodra er betaalde abonnementen komen. Meebouwen: TMDB-vermelding met logo
   ("uses the TMDB API but is not endorsed or certified by TMDB") op web en in de app, nu alleen in de README.
   Gebouwd in 0.19.59 (zie daar).
   - Volgorde: eigen TMDB-sleutel (beheer-UI of `TMDB_API_KEY`) > via vidalune.com (als de server
     gekoppeld is) > geen metadata.
   - Cloud: vaste lijst endpoints (zoeken, film- en seriedetails, seizoenen, collecties),
     Zod-validatie, alleen gekoppelde servers, TMDB-sleutel in het CEO-panel (niet in compose).
   - Gedeelde cache (~24 uur) en een wachtrij onder de TMDB-limiet (~50 verzoeken per seconde).
   - Afbeeldingen blijven direct van `image.tmdb.org` komen.
   - Ligt vidalune.com plat en is er een eigen sleutel, dan direct naar TMDB.
   - Let op de TMDB-voorwaarden: commercieel gebruik vraagt een licentie.
2. **Centrale herkenning via vidalune.com**
   - De cloud kiest de match en onthoudt correcties van gebruikers (bestandsnaam -> TMDB-id).
   - Herkenning op de eigen server (`matcher.ts`/`parser.ts`) blijft als terugval.
   - Eventueel later meer bronnen (bijvoorbeeld TVDB voor de afleveringsvolgorde van anime), elk opt-in
     en alleen met een licentie die het toestaat.
3. **Prestaties op zwakke servers** (2-core Athlon II X2 + NAS)
   - Achtergrondwerk loopt door tijdens het kijken, maar langzaam (nice/ionice, één taak tegelijk).
   - Optioneel onderhoudsvenster.
   - HLS voor gekopieerde video zonder het hele bestand te scannen.
   - CPU- en schijfbelasting op het dashboard.
   - Testen met een film van 2 uur op trage hardware.
4. **Afspelen**: adaptieve kwaliteit (transcoding stap 2), HLS in de app en op de Chromecast.
5. **Profielen** per gebruikersaccount (gedeeld account).
6. **Kijkbeleving**: billboard met automatische trailer, aanbevelingsrijen, voorbeeldbeelden bij het
   spoelen.
7. **Betere intro- en recapdetectie.**
8. **Verwijderen via Seerr** (Sonarr/Radarr).
9. **E-mailsysteem** op vidalune.com (alles in één keer).
10. **Manipulatiedetectie** voor toegang op afstand (alleen als er misbruik wordt gezien).
11. **TV-app** (Android TV), daarna de **Play Store** (1.0.0). Naar voren gehaald: zie "Vidalune als app op de
    Chromecast met Google TV" onder "Gemeld tijdens het testen" (na 0.19.81).

## Belangrijk: Quick Setup na installatie (gebruikerservaring / onboarding)

Doel: een nieuwe installatie moet stap voor stap duidelijk maken wat nog ingesteld moet worden. Een gebruiker mag niet hoeven raden welke instellingen nodig zijn of hoe die werken. Maak dit soepel, toegankelijk en bruikbaar voor zowel beginners als ervaren gebruikers.

- Toon na een nieuwe installatie en de eerste keer inloggen een begeleide **Quick Setup**. Geef aan welke stappen voltooid zijn, welke optioneel zijn en welke nodig zijn om de betreffende functie te gebruiken. Bied een optie om later verder te gaan; laat de setup daarna terug te vinden zijn in Instellingen.
- **Bibliotheken instellen:** leg in gewone taal uit wat een bibliotheek is en hoe de gebruiker films- en seriemappen kiest. Dit moet werken voor **zowel Docker-installaties als `.deb`-installaties**. Herken de installatiemethode en toon alleen paden die Vidalune bij die installatie daadwerkelijk kan zien. Bij Docker: leg volumes/mounts uit en geef voorbeelden van correcte Docker-volumes. Bij `.deb`: leg uit dat de gebruiker normale systeempaden kiest en geef duidelijke instructies over benodigde rechten/toegang voor de Vidalune-service. Laat de gebruiker de map selecteren via een mapkiezer, toon het volledige gekozen pad en valideer het vóór opslaan. Waarschuw voor root- of te brede paden en voor overlappende bibliotheken. Geef duidelijke foutmeldingen en concrete instructies om het op te lossen; scan niet automatisch een onbedoelde map.
- **Ondertiteling:** controleer of de ondertitelprovider al is ingesteld. Als dat niet zo is, bied tijdens Quick Setup een duidelijke stap om die in te stellen, met uitleg wat de provider doet, waar een account/API-gegevens verkregen worden en waar de gegevens in Vidalune ingevoerd moeten worden. Houd gevoelige gegevens afgeschermd en sla ze veilig op. Als de gebruiker dit overslaat, blijft Vidalune bruikbaar en is later duidelijk te zien hoe ondertiteling alsnog ingesteld kan worden.
- **TMDB:** controleer of metadata al werkt via een eigen TMDB API-sleutel of de gekoppelde Vidalune-relay. Als geen werkende methode is ingesteld, leg uit wat TMDB doet en bied de juiste instelopties met stap-voor-stap uitleg. Als de relay is ingeschakeld en TMDB via de relay beschikbaar is, hoeft de gebruiker niet onnodig zelf een sleutel te regelen. Test de verbinding en toon een begrijpelijke status en oplossing bij fouten. Maak duidelijk welke optie actief is en wat de terugvaloptie is.
- **Relay:** controleer of de server aan de Vidalune-relay gekoppeld is. Als dit nog niet is ingesteld, leg uit wat de relay doet, wanneer die nodig is (bijvoorbeeld toegang op afstand en eventueel centrale diensten zoals TMDB) en hoe de gebruiker de koppeling voltooit. Geef per stap aan wat vereist is, wat optioneel is en of er kosten/een abonnement van toepassing zijn. Test de verbinding na het instellen en geef concrete foutmeldingen en herstelstappen.
- **Genre-/categoriepagina’s (bibliotheek én Seerr):** maak overzichtelijke pagina’s en filters per genre, bijvoorbeeld actie, komedie, drama, horror en sciencefiction, zodat gebruikers films en series sneller kunnen vinden. Gebruik waar mogelijk genregegevens uit de metadata-provider en houd categorieën consistent tussen films en series. Pas dit ook toe op de Seerr-catalogus en zoekresultaten, zodat gebruikers daar eveneens op genre kunnen bladeren of filteren en vervolgens direct een titel kunnen openen of aanvragen. Toon alleen genres met resultaten, behandel lege resultaten en fouten duidelijk en zorg dat dit werkt op web en Android, in het Nederlands en Engels. De genrepagina’s van de eigen bibliotheek moeten blijven werken als Seerr niet is ingesteld; bij gekoppelde Seerr moeten genres ook beschikbaar zijn voor titels die daar ontdekt en aangevraagd kunnen worden. Voeg regressietests toe voor films, series, lege resultaten en Seerr in- en uitgeschakeld.
- **Seerr (optioneel):** controleer of Seerr al is ingesteld. Seerr is niet verplicht en moet duidelijk als optionele stap worden weergegeven. Leg in eenvoudige taal uit wat Seerr is en waarom het handig kan zijn: gebruikers kunnen vanuit Vidalune films en series zoeken en aanvragen, zodat ze voor die workflow niet steeds naar een aparte Seerr-interface hoeven. Bied tijdens Quick Setup de mogelijkheid om Seerr te koppelen met de benodigde URL en API-sleutel/token. Test de verbinding en toon een duidelijke status en foutmelding bij problemen. Als de gebruiker Seerr overslaat, blijft Vidalune volledig bruikbaar en moet later in de instellingen duidelijk uitgelegd worden hoe Seerr alsnog kan worden gekoppeld.
- **Sonarr & Radarr (optioneel, alleen voor de beheerder):** bied uitsluitend de beheerder tijdens Quick Setup de mogelijkheid om Sonarr en Radarr te koppelen. Gewone gebruikers mogen deze integraties en beheerfuncties nergens in Vidalune zien. Leg duidelijk uit wat beide diensten doen en dat ze niet verplicht zijn voor Vidalune. De koppeling moet de beheerder vanuit Vidalune inzicht geven in de aanwezige films en series en beheeracties mogelijk maken zonder steeds naar de aparte Sonarr/Radarr-interface te hoeven gaan. Toon bijvoorbeeld status, titel en relevante informatie en bied de beheerder de mogelijkheid om een film of serie vanuit Vidalune te verwijderen. Voeg daarnaast een duidelijke knop toe om voor Sonarr of Radarr rechtstreeks de bijbehorende webinterface te openen. Gebruik per dienst de benodigde URL en API-key, test de verbinding en geef duidelijke foutmeldingen. Bewaar API-gegevens veilig. Als Sonarr/Radarr niet worden gekoppeld, blijft Vidalune volledig bruikbaar.
- De relay en TMDB moeten dezelfde logica volgen: als de relay correct is gekoppeld en een dienst via de relay beschikbaar is, vraag de gebruiker niet onnodig om die dienst lokaal opnieuw in te stellen. Controleer de werkelijke configuratie en bereikbaarheid in plaats van alleen te controleren of een veld gevuld is.
- Voeg bij iedere stap contextuele uitleg, voorbeelden, links naar de relevante handleiding en een knop om de instelling direct te openen toe. Gebruik duidelijke taal, geen onverklaarde technische termen. Zorg dat de setup en uitleg volledig beschikbaar zijn in het Nederlands en Engels.
- Maak een overzichtelijk eindscherm met **gereed**, **optioneel overgeslagen** en **actie vereist**. Toon alleen vervolgstappen die voor deze installatie relevant zijn. Geef vanuit het dashboard waarschuwingen wanneer een nog niet ingestelde functie voor het eerst wordt gebruikt, met een directe link naar de juiste instelling.
- Schrijf een volledige handleiding voor iedere stap: wat de instelling doet, waarom die nodig kan zijn, wat de gebruiker nodig heeft, waar gegevens vandaan komen, hoe de instelling ingevuld wordt, hoe de verbinding getest wordt en hoe veelvoorkomende fouten opgelost worden. Werk de handleiding bij wanneer instellingen of installatie veranderen.
- Test een volledig nieuwe installatie vanaf nul, inclusief Docker en `.deb` waar van toepassing: Quick Setup moet correct herkennen wat al is ingesteld, ontbrekende onderdelen uitleggen, optionele stappen kunnen overslaan en bestaande configuratie bij upgrades behouden. Test ook ongeldige paden, niet-bereikbare relay/TMDB-diensten en ontbrekende ondertitelinstellingen. Voeg regressietests toe; sla configuratie nooit stilzwijgend over en overschrijf bestaande instellingen niet zonder toestemming.

**Acceptatiecriterium:** een nieuwe gebruiker kan Vidalune installeren (Docker of `.deb`) en met behulp van de Quick Setup zelfstandig een bibliotheek instellen en begrijpen hoe ondertiteling, TMDB, relay en optioneel Seerr geconfigureerd worden. Iedere ontbrekende of defecte instelling heeft een concrete uitleg en vervolgstap. Er wordt niets onnodig dubbel ingesteld als het al via de relay beschikbaar is. Genre-/categoriepagina’s moeten het vinden van films en series in zowel de eigen bibliotheek als de optionele Seerr-catalogus vereenvoudigen.

## Versie 0.19.25

### Filmischer Vidalune-startscherm
Maak de homepage visueel meer cinematografisch met een grotere full-bleed hero, prominente titel en duidelijke Play-/Details-acties in Vidalune-kleuren. Behoud de persoonlijke hervatselectie, voortgang en bestaande kijkrijen. Quick Setup blijft openstaand werk.
- GitHub Actions CI-testfout herleid tot verouderde versieassertie in `backend/test/authorization.test.ts`; bijgewerkt naar 0.19.25.

## Versie 0.19.26

### Compactere hero op de homepage
Verklein de filmische hero zodat de eerste kijkrij eerder zichtbaar is. Geef op desktop het artwork meer ruimte naast de tekst en acties; behoud de persoonlijke hervatselectie en voortgang.

## Versie 0.19.28

### Automatische serververbinding en direct afspelen
- Docker-image job `publish` faalde doordat ongeldige Docker Hub-credentials een 401 gaven. Docker Hub
  is optioneel gemaakt: de GHCR-publicatie gaat door en Docker Hub-tags worden alleen gepubliceerd na
  een geslaagde login.
- Verwijder verplichte handmatige domeininvoer. Bij koppelen krijgt iedere server automatisch een eigen hostname onder het Vidalune-domein.
- De accountservice gebruikt Cloudflare DNS-01 voor A/AAAA en certificaatvalidatie. Cloudflare-proxying staat uit op de directe hostname; TLS-privésleutels worden op de mediaserver gegenereerd en verlaten die niet.
- De server meldt periodiek het waargenomen publieke IP en de ingestelde externe poort. De accountservice houdt DNS bij en controleert van buitenaf of de poort bereikbaar is.
- De mediaserver bedient directe mediarequests via een afzonderlijke HTTPS-listener (standaard TCP 32400); de beheerder stelt de publieke routerportforwarding handmatig in via Vidalune.
- `app.vidalune.com` blijft aanmelden, serverkeuze en bediening afhandelen. Video, byte-ranges, HLS-segmenten en benodigde ondertitels gaan rechtstreeks van de mediaserver naar de browser; ze gaan nooit via de accountsite of cloudrelay.
- Verberg het handmatige Server-URL-veld als verbindingsvereiste. Toon automatisch status en instructies voor poortmapping, dubbele NAT/CGNAT, DNS, certificaat en bereikbaarheid. Als directe toegang faalt, meld dit duidelijk; proxy video niet stilzwijgend via de accountsite.
- Externe DNS- en certificaatbeheer gebruiken Cloudflare-credentials die alleen als deployment secret op de accountservice staan; vraag serverbeheerders nooit om domein, DNS-token of certificaat.
- Test koppelen zonder domeininstelling, intern afspelen, extern afspelen via één doorgestuurde poort, volledige films, hervatten, byte-range-seek, HLS, audio, ondertitels, IP-wijziging, certificaatvernieuwing en onbereikbare poort. Verifieer dat videobytes rechtstreeks tussen server en browser lopen.
- Werk README, accountsite en Engelse/Nederlandse beheerteksten bij: buitenshuis gaat media rechtstreeks naar de server via het automatische HTTPS-adres; daarvoor is één bereikbare poort nodig. De accounttunnel is alleen voor bediening.
- Lokaal groen: cloud DNS/TLS/direct-access/link (19), tunnelgrenzen (2), site/compose (2), heartbeat-IP-privacy (1), backend-versieasserties (27), backend media-gates (42), web player/Cast (24), app-typecheck, app-tests (110) en Android JS/Hermes-bundel-export, ESLint, backend/cloud/frontend-typechecks en backend/frontend/cloud-builds.
- Nog te valideren: Android APK/native build (Android SDK en Java ontbreken hier); de volledige Docker/.deb-installatie op Linux (Docker CLI ontbreekt hier); live DNS, certificaat en de ingestelde TCP-poort met `CLOUDFLARE_API_TOKEN` op de accountservice.

## Versie 0.19.33

### Endpoint discovery en directe media
- De cloud-image-workflow slaat nu ook overgeslagen Android-runs over; eerder startte die na een overgeslagen run door een mislukte Debian-build en faalde bij het ontbreken van releasepackages. Een mislukte APK-build blijft de websitepublicatie niet blokkeren.
- De beheerder stelt de publieke TCP-poort in via de Vidalune-beheerpagina; DNS- en certificaatuitgifte blijven achtergrondwerk en hun interne voortgang wordt niet getoond.
- Na het aanmaken van het DNS-01-record controleert de CA de DNS-uitdaging zelf; Vidalune wacht niet eerst op zijn eigen recursieve DNS-cache.
- Direct play is opnieuw opgebouwd vanaf de rollbackrelease `v0.19.32`; één publieke serverpoort is instelbaar via de website en de featurebranches blijven als referentie behouden.
- De geauthenticeerde server-heartbeat meldt private LAN-endpoint hints; de Account Service bepaalt het publieke IP uitsluitend uit de waargenomen requestbron.
- De serverlijst/open-handshake geeft LAN-endpoints eerst, daarna de publieke HTTPS-host en bestaande adressen. Web/Android testen directe kandidaten en gebruiken een per-bestand HS256 playback-JWT van de mediaserver; de HTTPS-medialistener weigert requests zonder JWT.
- De interne listener gebruikt standaard TCP 32400; de beheerder vult de publieke poort in op de website. Drizzle `0014` bewaart de listenerdefault en `0015` voegt LAN-endpoints toe.
- Relay/control blijft voor account, browsen en bediening. Relay en `app.vidalune.com`-API-proxy weigeren stream-, HLS-, subtitle- en playback-artworkbytes met HTTP 409.
- De accountwebclient gebruikt de publiek beheerde HTTPS-host. Een browser kan een certificaat voor de verborgen host niet valideren wanneer hij rechtstreeks naar een RFC1918-IP gaat; Android test LAN best-effort en valt na TLS-/routefout terug op public.
- Optionele split DNS kan dezelfde beheerde hostname binnenshuis naar het LAN-IP laten wijzen; publieke DNS blijft naar het waargenomen WAN-IP wijzen en de certificaat-hostnaam verandert niet.
- NAT-PMP/STUN/ICE/TURN zijn niet toegevoegd. TURN blijft expliciet geen standaard mediafallback.
- Lokaal groen: backend cloud-link/Cast/remote-access/direct-porttests, cloud endpoint discovery en relaygrenzen/CSP, volledige frontendtests, app-tests, alle vier TypeScript-checks, backend/cloud/frontend-productiebuilds, frontend-Brotli-precompressie en Android Hermes-export.
- Nog te valideren: native APK-build (Android SDK/Java ontbreken), Linux Docker/.deb-installatie en live WAN/NAT/TLS op echte router- en CGNAT-netwerken. De volledige cloud-suite heeft bekende Windows-only shell/static-asset fixturefouten; de relevante directe-toegang- en relaytests slagen.

## Versie 0.19.34

### Eigen HTTPS-serverdomein toestaan in de hosted player
- De CSP van `app.vidalune.com` staat de automatische `*.media.vidalune.com`-host toe, maar blokkeerde de HTTPS-origin van een geselecteerde server met een eigen domein.
- Voeg alleen de HTTPS-origin van de geselecteerde server toe aan `connect-src` en `media-src`; behoud de bestaande automatische media-hostallowlist.
- Regressietest in `cloud/test/relay.test.ts` voor een server op een eigen HTTPS-domein.
- Release-tag, APK, beide `.deb`-bestanden en cloud-image gepubliceerd.

## Versie 0.19.35

### Automatische directe playbackdiagnose
- De playback-response mag de accountsite nooit als media-endpoint aanbieden. Video, audio, HLS en ondertitels gaan rechtstreeks van server naar player.
- Toon de automatisch toegewezen hostname en DNS-, TLS- en poortstatus op de accountbeheerpagina, inclusief de ontbrekende stap.
- Laat de automatische mediahost de enige publieke media-route blijven; geen handmatige domeininvoer.
- Regressietests controleren dat `app.vidalune.com` geen media-endpoint wordt en dat provisioningstatus zichtbaar is.
- De accountsite wordt uit web- en Chromecast-media-endpoints gefilterd; zonder direct endpoint gaat er geen media via Vidalune.com.
- Beheer toont automatisch serveradres en DNS-, TLS- en poortstatus; geen handmatige domeininvoer.
- Release-tag en Docker-images gepubliceerd.

## Versie 0.19.36

### Wachten op DNS-01-propagatie
- De cloudlog toonde dat Let’s Encrypt `NXDOMAIN` kreeg voor `_acme-challenge.<server>.media.vidalune.com` direct na het aanmaken van de tijdelijke TXT-record.
- Wacht op zichtbaarheid via publieke DNS-over-HTTPS voordat de ACME-validatie start; verwijder het TXT-record na de challenge.
- Regressietest simuleert eerst `NXDOMAIN` en daarna zichtbaarheid van de challenge.
- Geïmplementeerd, maar productie-DNS toont dat recursieve resolvers de eerdere NXDOMAIN blijven cachen.

## Versie 0.19.37

### ACME TXT-record direct bij Cloudflare verifiëren
- De mediaserver rapporteerde `NXDOMAIN` voor de ACME-TXT-record; publieke A-record en Cloudflare-zone-delegatie zijn wel zichtbaar.
- Controleer de TXT-record rechtstreeks bij alle autoritatieve Cloudflare-nameservers, niet via een recursieve resolver met negatieve cache.
- Verberg het automatisch toegewezen hostname-adres in de beheerinterface; behoud alleen de verbindingsstatus.
- De release is compleet: tag, APK, beide `.deb`-pakketten en images gepubliceerd.

## Versie 0.19.38

### Oude TXT-challenges opruimen
- De autoritatieve servers bevatten meerdere TXT-waarden voor `_acme-challenge.<server>.media.vidalune.com`; Let’s Encrypt meldde `Incorrect TXT record`.
- Verwijder bestaande TXT-challenges op die exacte serverhost vóór een nieuwe challenge wordt toegevoegd.
- Ga pas verder als alle autoritatieve serveradressen uitsluitend de actuele challengewaarde teruggeven.
- Test Cloudflare-opruiming en wachten bij een gemengde oude/nieuwe TXT-response.
- Productie toonde `0/2` autoritatieve nameservers: de controle eiste antwoord van elk nameserveradres, ook IPv6, dat in Docker onbereikbaar is.

## Versie 0.19.39 (onbereikbare nameserveradressen)

### Autoritatieve TXT-controle zonder IPv6-afhankelijkheid
- Negeer nameserveradressen die niet antwoorden; een nameserver telt als gereed zodra de bereikbare adressen uitsluitend de actuele challenge geven.
- Toon per adres de foutcode in de logregel, zodat een mislukte propagatie diagnosticeerbaar blijft.
- Test een IPv6-adres dat time-out geeft naast een werkend IPv4-adres.
- Gepubliceerd. Productie toonde daarna dat de certificaataanvraag langer duurt dan de 45 seconden die de mediaserver wacht.

## Versie 0.19.40 (asynchrone certificaatuitgifte)

### Certificaat op de achtergrond uitgeven
- De accountservice start de uitgifte in de achtergrond en antwoordt na maximaal 25 seconden `202 pending`; de mediaserver vraagt elke 10 seconden opnieuw met dezelfde sleutel.
- Een afgeronde uitgifte blijft 10 minuten beschikbaar, zodat een verloren antwoord geen tweede certificaat bij Let's Encrypt aanvraagt (limiet: 5 identieke certificaten per week).
- De mediaserver bewaart zijn privésleutel vóór de aanvraag en stuurt een sleutel-id mee; een certificaat dat niet bij de sleutel past wordt geweigerd.
- Tests: pending/gedeelde job/bewaard resultaat, mislukte uitgifte, gedraaide sleutel en het pollen van de mediaserver.
- Gepubliceerd; de uitgifte liep nu door, maar Let's Encrypt weigerde de TXT-waarde (`Incorrect TXT record`).

## Versie 0.19.41 (juiste DNS-01-TXT-waarde)

### Oorzaak van alle certificaatfouten
- `acme-client` geeft voor DNS-01 al de SHA-256-digest door als TXT-waarde (`client.js` `getChallengeKeyAuthorization`, `verify.js` vergelijkt die waarde). Onze code hashte die waarde nog een keer, dus Let's Encrypt kon nooit de juiste TXT-record vinden.
- Publiceer de doorgegeven waarde ongewijzigd; de eigen propagatiecheck gebruikt dezelfde waarde.
- Een test legt het gedrag van de bibliotheek vast (dns-01-waarde is de digest van de ruwe key authorization) en de issuer-test verwacht nu de ongewijzigde waarde.
- Gevalideerd in productie: CI en live certificaatuitgifte; afspelen via `app.vidalune.com` werkt.

## Versie 0.19.42 (optimizerwachtrij en snellere kopieën)

### Beheerpagina Optimalisatie
- Nieuw tabblad Optimalisatie onder Beheer: wat bezig is (met voortgang), wat wacht (met plek in de rij), mislukte en verouderde kopieën met de foutmelding, en klare kopieën met grootte.
- Opnieuw proberen en verwijderen vanaf de pagina; een kopie die wordt gemaakt kan niet worden verwijderd. De pagina vernieuwt zichzelf zolang er iets wacht of bezig is.
- Toont wanneer de kopie op pauze staat omdat er gescand wordt of iemand kijkt terwijl de server druk is.
- Backend: GET /api/admin/optimizations (alleen beheerder, zonder bestandspaden).

### Sneller maken
- ffmpeg gebruikt alle kernen (maximaal vier) in plaats van één, en de software-x264-preset is superfast in plaats van eryfast.
- Pauzeren (SIGSTOP) gebeurt alleen nog als er gescand wordt, of als er gekeken wordt én de server druk is. De eigen belasting van de kopie telt niet mee voor die beoordeling (machineBusy(ownLoad)), anders zou de kopie zichzelf pauzeren.
- CPU-prioriteit blijft nice 10, zodat kijkers voorrang houden.

## Versie 0.19.43 (DNS-opschoning)

### Records van verdwenen servers verwijderen
- Elk uur (en een minuut na het starten) vergelijkt de accountservice de adresrecords in de Cloudflare-zone met de serverlijst. Alleen records met het commentaar Vidalune direct server access onder DIRECT_DOMAIN worden aangeraakt.
- Een record gaat weg als de server niet meer in de database staat, niet meer aan een account gekoppeld is, of als de heartbeat 24 uur stil is én de directe poort niet antwoordt (HEAD op /api/server/direct/health). Een server die weer meldt, krijgt zijn record binnen 5 minuten terug.
- DELETE /api/server (de server wist zichzelf) verwijdert het record nu eerst.
- Het CEO-overzicht toont de DNS-records in gebruik tegen DNS_RECORD_LIMIT (standaard 200) en waarschuwt vanaf 80 %. De accountservice logt dezelfde waarschuwing.
- Niet gebouwd: stap 2 (groter plan) en stap 3 (eigen autoritatieve DNS), zie "DNS-recordlimiet" hierboven.

## Versie 0.19.44 (repo-brede bugfixronde)

- Correctie op verzoek van de eigenaar: de bediening voor compatibele kopieën hoort onder Beheer > Optimalisatie, niet onder film-/afleveringsdetails. Beheer krijgt bibliotheekzoeken, film-/serie-/afleveringkeuze, bronbestandskeuze en 720p/1080p-profielen; starten/verwijderen ververst de wachtrij. De oude detailbediening is verwijderd.
- Eigenaar bevestigde op 8 okt dat release 0.19.43 compleet is (APK en beide `.deb`-pakketten) en gaf toestemming om deze bugfixversie te committen, pushen en als PR te openen.
- Gevraagd 8 okt: hele repo controleren, niet alleen de vorige PR. Controle omvat backend, frontend, cloud, app, CI en verpakkingsscripts; dit is geen garantie dat er geen andere bugs bestaan.
- DNS-opruiming: heartbeat opnieuw controleren na de poortprobe; een server die tijdens de probe terugkomt blijft behouden.
- Cloudflare: mislukte zonezoekactie niet permanent cachen; volgende poging kan herstellen zonder herstart.
- Backend: echte bestandsnaam tonen op Windows; legale mapnamen die met twee punten beginnen niet als traversal afwijzen.
- Cloud: `fileURLToPath` voor lokale pagina-, frontend- en downloadpaden; herstelt 404's op Windows en ondersteunt spaties in installatiepaden.
- App: cloudtime-out blijft actief tijdens het lezen van de body; ticketaanmelding krijgt ook een time-out.
- Webplayer: castlisteners opruimen bij sluiten; fouten bij castseek tonen in plaats van een onbehandelde promise rejection.
- Mapwatcher: verplaatste/verwijderde mediafolders met punten in hun naam herkennen; gedeeltelijke downloads blijven genegeerd.
- Backupfixtures: SQLite-handles sluiten, CRLF-archiefuitvoer ondersteunen en CLI met Node/tsx uitvoeren in plaats van de platformspecifieke npx-wrapper. Alle elf backuptests slagen lokaal.
- Gerichte regressietests toegevoegd of bestaande tests uitgebreid. Eindcontroles na de versiebump; Linux FFmpeg-, shell-, Docker- en native APK-controles blijven nodig op CI.
- Eindcontrole: frontend 289 tests en app 113 tests slagen; cloud 122 tests slagen, drie installer-shelltests zijn hier niet uitvoerbaar. Backend 514 geslaagd in de volledige ronde voor de watcherfix; daarna alle vijf watchertests geslaagd. Resterend: FFmpeg ontbreekt, symlinkrechten ontbreken en een worker-timingtest is op deze machine niet stabiel. Productiebuilds en alle vier typechecks slagen; lint heeft vier bestaande hookwaarschuwingen en geen fouten.

## Versie 0.19.45 (hervatbare en stopbare optimalisaties)

- Eigenaar vroeg op 8 okt om optimalisatie te laten doorgaan na updates en om lopende taken te kunnen stoppen; 0.19.44 werd tijdens het werk gemerged. Eigenaar bevestigde een complete 0.19.44-release en gaf toestemming voor een nieuwe 0.19.45-PR.
- Optimalisatie hervat na update/herstart vanaf opgeslagen, afgesloten segmenten van ongeveer 60 seconden; alleen het onafgemaakte deel wordt opnieuw gecodeerd. FFmpeg-segmentlijsten worden met `csv-parse` gelezen; checkpoints en encoderinstellingen staan atomisch in de Vidalune-datamap. Die datamap moet behouden blijven.
- Beheer kan een wachtende of lopende optimalisatie stoppen en later hervatten. Een handmatig gestopte taak blijft gestopt na een herstart. Verwijderen ruimt de checkpoints op; tijdens stoppen is verwijderen/hervatten geblokkeerd totdat de worker echt klaar is. Stoppen is alleen toegestaan voor beheerders.
- Bestaande taken uit de oude versie hebben nog geen hervatbare segmenten: die beginnen bij de eerste upgrade naar deze implementatie eenmalig opnieuw. Geen herstel beloven van oude, onafgemaakte MP4-bestanden.
- Tijdens de echte hervattest gevonden frameverlies door encoderlatentie opgelost: checkpoint-encodes gebruiken geen B-frames en verschuiven geen negatieve timestamps. Exacte frameaantallen en audio/video-timing worden getest op 24 en 23,976 fps.
- Echte FFmpeg-tests: stop via beheer-API, update/shutdown, herstart, framecontinuïteit, audio/video-timing en opruiming. Alle 17 optimizerchecks en samen 70 gerichte backendchecks (inclusief afspelen, auth en versierapportage) slagen lokaal met tijdelijk geïnstalleerde portable FFmpeg/FFprobe; 29 frontend-/vertaalchecks slagen. Een voltooide encode blijft herkenbaar na een herstart tijdens samenvoegen, ook met kleine verschillen tussen audio- en videoduur. Linux/GPU en een volledige film op de NAS/zwakke server blijven door CI/eigenaar te testen.
- Eindcontrole 0.19.45: alle 293 frontendtests slagen; root-typechecks, lint (geen fouten, vier bestaande waarschuwingen), productiebuilds, backend-releasebundle en `git diff --check` slagen. De CSV-parser wordt als runtime-dependency meegenomen in Docker en `.deb`. `npm install` meldde zeven dependency-advisories (vier moderate, drie high); geen brede dependency-upgrades in deze gerichte optimizerreparatie.
- CI meldde één frame verschil bij de 23,976-fps-hervattest. Hervatseek krijgt een marge van één milliseconde tegen naar boven afgeronde CSV-/containertimestamps. De test vergelijkt alle uitvoerframes exact met de werkelijk aanwezige bronframes, niet met een aangenomen frameaantal van een `-shortest`-fixture; opwaartse afronding en de nulgrens worden expliciet getest. Alle 18 optimizerchecks slagen lokaal; bevestiging met de CI-FFmpeg-versie blijft nodig.

## Versie 0.19.46 (ondertitels na vooruitspoelen)

- Eigenaar meldde dat ondertitels op de website niet meegaan of blijven hangen na vooruitspoelen en vroeg app/casten mee te controleren. Eigenaar bevestigde de complete 0.19.45-release en gaf toestemming voor publicatie van 0.19.46.
- Website: de gekozen ondertitel bij laat laden opnieuw koppelen via het niet-bubbelende track-load-event in capturefase; selecteren via het eigen HTML-trackelement in plaats van de veranderlijke browserindex. Dit blijft correct bij extra native/in-band tracks.
- Website: oude tekst tijdens seeken en streamvervanging verbergen; de gekozen track na seeked herstellen en de overlay aan de actuele stream/herlaadversie koppelen. Regressies dekken vooruit/terug en remux met verschoven WebVTT-offset.
- Casten vanaf website en Android: actuele ondertitelkeuze bewaren tijdens asynchrone seek/load; na loadMedia een tussentijdse keuze of uitschakeling opnieuw toepassen zodat de tv geen oude selectie herstelt.
- De Android-app zelf gebruikt al onverschoven cues op de absolute filmklok (streamoffset plus lokale speeltijd). Geen browsertrackfix overgenomen; extra regressietest voor vooruit-/terugspoelen toegevoegd.
- Gerichte web/player/cast/overlaychecks: 13 geslaagd. Gerichte app/cast/playbackchecks: 30 geslaagd. Een echte telefoon/Chromecast en volledige-filmtest blijven nodig; browsercontrole is in deze omgeving eerder door netwerkbeleid geblokkeerd.
- Eindcontrole 0.19.46: alle 295 frontendtests en 116 apptests slagen; 27 backend-auth-/autorisatietests slagen na de versiebump. Root- en app-typechecks, productiebuilds en lint (geen fouten, vier bestaande waarschuwingen) slagen.
- CI vond oude tekst in de render direct na een remux-streamwissel: wissen in een passive effect was te laat. Captions dragen nu hun video-, track- en timingidentiteit en zijn in dezelfde render ongeldig als die verandert. Extra test controleert dit in de commit vóór passive effecten; de oorspronkelijke onmiddellijke seekassertion blijft ongewijzigd. Alle 296 frontendtests, frontend-typecheck en lint (geen nieuwe fouten) slagen lokaal; CI opnieuw laten bevestigen.

## Versie 0.19.47 (cast-ondertitelstijl, bugaudit en vervangen schijf)

- Bevat PR #131 (verbeterde cast-ondertitelstijl, na de 0.19.46-tag gemerged) en alles van branch
  `claude/sweet-meitner-2lgfrj`: ondertitelverschuiving na spoelen bij MPEG-TS, alle bevestigde bugs uit de
  audit van 11 okt behalve 8, de HLS-herstarttijden (`frag_discont`), de bevestiging bij een leeggemaakte of
  vervangen schijf, `shell-quote`/`source-map-js` in de app-lockfile en de planning-updates. Details staan
  onder "Stand van zaken".
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1947) en beide lockfiles bijgewerkt.
- Na de merge: release `v0.19.47` controleren (APK en beide `.deb`'s). Op echte hardware te testen:
  volgende aflevering tijdens casten, app-bugs 9 en 12, en `frag_discont` met FFmpeg 5.1 (Debian 12).

## Versie 0.19.48 (aanvraagknop na aanvragen)

- Op verzoek van de eigenaar ("maak het klaar en merge het", 11 okt): de fix voor de aanvraagknop die bij
  een serie bleef staan zolang een aanvraag op goedkeuring wacht (zie "Stand van zaken"). Versie in alle
  `package.json`'s, `app/app.json` (versionCode 1948) en beide lockfiles bijgewerkt.
- PR #133 gemerged 11 okt; release `v0.19.48` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.49 (ondertitels vooraf klaarzetten en onderhoudsvenster)

- Op verzoek van de eigenaar ("Bouw het", 12 okt), na zijn melding dat ondertitels lang op zich laten wachten.
  Daarna: "Voeg ook de tijdvak in de PR" (12 okt).
- Eén leesronde per bestand: vraagt een kijker een ingebouwde ondertitel op, dan schrijft FFmpeg alle
  tekstondertitels van dat bestand in dezelfde keer (`EmbeddedSubtitleExtractor.extract` met `also`). Lukt
  dat niet, dan alleen de gevraagde. Een tweede kijker of de achtergrondtaak wacht op een lopende leesronde
  in plaats van een tweede te starten. Time-out: 10 minuten, of langer voor grote bestanden (10 MB/s).
- `SubtitlePrefetcher` (`backend/src/services/subtitle-prefetch.ts`): pakt op de achtergrond de
  tekstondertitels van alle bestanden uit, nieuwste eerst, één bestand tegelijk met nice 19. Stopt het
  bestand dat hij leest zodra iemand gaat kijken of het venster sluit (niets half bewaard, later opnieuw),
  behalve als een kijker op juist die ondertitel wacht. Een mislukt bestand wordt pas opnieuw geprobeerd als
  het bestand verandert (in het geheugen; na een herstart opnieuw). Na elke scan wordt hij gewekt. Dezelfde
  cachebestanden als voorheen, dus de speler hoeft niets te weten.
- **Onderhoudsvenster** (Beheer > Server, standaard 02:00–06:00, servertijd via TZ, mag over middernacht):
  binnen het venster werkt de taak zodra er niemand kijkt; "Ook buiten het venster werken als de server stil
  is" (standaard aan) laat hem ook daarbuiten werken na 15 minuten zonder kijkers en zonder scan. De pagina
  toont de servertijd en tijdzone, zodat een verkeerde TZ opvalt. `maintenanceStart`/`maintenanceEnd`
  (Zod: HH:MM) en `maintenanceOutside` in de instellingen, `inMaintenanceWindow`
  (`backend/src/services/maintenance-window.ts`). Dit is het begin van de geplande taken; de volledige pagina
  Beheer > Geplande taken (per taak aan/uit, eigen schema, geavanceerde weergave) is nog niet gebouwd.
- Beheer > Server: schakelaar "Ondertitels vooraf klaarzetten" (standaard aan) met hoeveel bestanden nog te
  doen zijn en of hij op het venster wacht. Engels en Nederlands; README bijgewerkt.
- Nog niet: de melding "Ondertitel laden…" in de speler.
- Tests: echte FFmpeg (alle sporen in één leesronde, stoppen zonder halve bestanden, kijker die aanhaakt,
  kijker precies bij het stoppen, verzoek via de route), de taak (wachten op stilte, scan, uit, venster,
  alleen-venster en stoppen bij sluiten, stoppen bij kijken, mislukt pas opnieuw na wijziging), het venster
  (over middernacht, grenzen, tijdnotatie) en de instellingen-API; frontend: schakelaars, venster en
  servertijd. Backend 576, frontend 311, cloud 128, app 150 tests slagen; alle typechecks, lint (0 fouten, 4
  bekende waarschuwingen) en de productiebuilds slagen. Op de NAS te testen: na de update een ondertitel
  kiezen bij een groot bestand nadat het venster (of een stil kwartier) voorbij is; controleren dat de
  getoonde servertijd klopt.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1949) en beide lockfiles bijgewerkt.
- PR #134 gemerged 12 okt; release `v0.19.49` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.50 (spoelen binnen één stream)

- Gemeld door de eigenaar (12 okt): bij vooruitspoelen zie je de achtergrondfoto in plaats van de film. Oorzaak:
  bij een remux (video gekopieerd, bv. MKV met DTS) maakt de website bij elk spoelen een nieuwe stream; het
  nieuwe `<video>`-element toont de `poster` tot het eerste beeld. HLS (stukjes, één stream) werd voor gekopieerde
  video op de website niet gebruikt, omdat de keyframes eerst het hele bestand lezen. Besluit eigenaar: "Ja, ik
  wil dat het bekijken van een film/serie echt het beste gevoel is".
- De achtergrondtaak (Beheer > Server, nu "Bestanden vooraf klaarzetten voor afspelen") zoekt per bestand ook de
  keyframes (`HlsSessions.learn`, lage prioriteit, stopbaar, niets half bewaard; een kijker die wacht houdt het
  lezen gaande). Alleen voor bestanden die niet overal direct spelen (`needsKeyframes`: niet MP4/M4V/MOV met
  H.264 en AAC/MP3). Twee leesrondes per bestand (ondertitels met FFmpeg, keyframes met FFprobe); samenvoegen
  kan later. Zijn de keyframes bekend, dan biedt `/api/media/:id/playback` de website HLS aan voor gekopieerde
  video: spoelen blijft in één stream, gemaakte stukjes komen direct terug.
- Terugval zolang de keyframes nog niet bekend zijn: de speler tekent vóór de nieuwe stream het laatste beeld op
  een `<canvas>` boven de video, tot het eerste nieuwe beeld er is (geen achtergrondfoto meer).
- Niet veranderd: de app (eigen speler) en `seekLanding`; de Chromecast gebruikte al HLS.
- Tests: keyframes stoppen/aanhaken (echte FFprobe), achtergrondtaak (alleen nodige bestanden, stoppen bij kijken,
  mislukt pas opnieuw na wijziging), HLS-aanbod na keyframes (faalt op oude code), speler houdt het laatste beeld
  vast (faalt zonder de wijziging). Backend 580, frontend 312, cloud 128, app 150 tests; typechecks, lint (4 bekende
  waarschuwingen) en builds slagen. Op echte hardware te testen: na een nacht in het venster een MKV met DTS
  vooruit/terug spoelen op de website.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1950) en beide lockfiles bijgewerkt.
- PR #135 gemerged 12 okt; release `v0.19.50` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.51 (zijbalk in Beheer)

- Op verzoek van de eigenaar (12 okt, met ontwerpafbeelding): Beheer krijgt een zijbalk in plaats van de twee
  rijen tabbladen bovenaan. De bovenste sitenavigatie blijft. Vier groepen met iconen:
  Systeembewaking (Dashboard, Activiteit, Logboek, Auditlogboek, Meldingen), Inhoud en bibliotheken
  (Bibliotheken, Metadata, Bibliotheekgezondheid, Intro's en aftiteling, Optimalisatie, Opschonen), Koppelingen
  en onderhoud (Sonarr en Radarr, Vidalune-account, Server, Back-up) en Gebruikers en rechten (Gebruikers).
  Het ontwerp noemde minder onderdelen dan er zijn; alle bestaande pagina's en adressen blijven, niets is
  samengevoegd of hernoemd.
- Mobiel: een knop met het huidige onderdeel klapt dezelfde gegroepeerde lijst open en sluit na een keuze.
- `frontend/src/pages/admin/AdminLayout.tsx`, groepsnamen in `i18n/{en,nl}/admin.ts`. Test
  `AdminLayout.test.tsx` (alle onderdelen, actieve pagina, ongelezen meldingen, mobiel menu). Screenshots
  pc/mobiel naar de eigenaar gestuurd.
- Backend 580, frontend 314, cloud 128 en app 150 tests slagen; typechecks, lint (4 bekende waarschuwingen) en
  builds slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1951) en beide lockfiles bijgewerkt.
- PR #136 gemerged 12 okt; release `v0.19.51` gecontroleerd: APK en beide `.deb`'s aanwezig. De docker-check faalde
  eenmaal op een npm-netwerkfout in GitHub Actions en slaagde na één herstart.

## Versie 0.19.52 (zijbalk tegen de rand)

- Feedback van de eigenaar op 0.19.51 (12 okt, screenshot): "groter maken en meer aan de zijkant plaatsen".
  Op tablet en pc staat de zijbalk nu tegen de linkerrand van het scherm, over de volle hoogte onder de
  bovenbalk (sticky, eigen achtergrond en rand, geen zichtbare schuifbalk), 16rem breed (18rem vanaf lg) met
  grotere tekst (15px) en iconen. De inhoud vult de rest van het scherm (max. 100rem) met de titel erboven.
  Mobiel ongewijzigd. Nieuwe screenshots (1870 breed en mobiel) naar de eigenaar gestuurd.
- Backend 580, frontend 314, cloud 128 en app 150 tests slagen; typechecks, lint (4 bekende waarschuwingen) en
  builds slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1952) en beide lockfiles bijgewerkt.
- PR #137 gemerged 12 okt; release `v0.19.52` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.53 (beheerinstellingen op de juiste pagina)

- Gemeld door de eigenaar (12 okt): "ik zie dingen op plekken staan waar het eigenlijk niet hoort". Beheer > Server was
  een verzamelbak. Nu staat elke instelling op de pagina van haar onderwerp:
  - Server: alleen servernaam, updatemelding, versie en mediamappen.
  - Bibliotheken: Scannen (schema, map bewaken, scannen bij start, uitstellen tijdens kijken).
  - Metadata: TMDB-sleutel, metadatataal en volwassen titels, boven de lijst met na te kijken titels (ook zonder sleutel).
  - Intro's en aftiteling: Detectie-instellingen (aan/uit, beeld, delen met andere servers); de statusregel linkt ernaar.
  - Nieuw **Afspelen** (onder Inhoud en bibliotheken): video omzetten (transcoding) en online ondertitels.
  - Nieuw **Onderhoud**: onderhoudsvenster, buiten het venster werken en bestanden vooraf klaarzetten.
  - Nieuw **Koppelingen** (vervangt Sonarr en Radarr): Seerr plus Sonarr en Radarr; `/admin/arr` stuurt door.
- Elk paneel slaat alleen zijn eigen velden op (de API accepteerde al losse velden; backend ongewijzigd). Gedeelde hook
  `useServerSettings`, panelen in `SettingsPanels.tsx`, pagina's `Playback.tsx` en `Integrations.tsx`.
- Verwijzingen "Admin → Server" bijgewerkt in de README, foutmeldingen (Seerr → Koppelingen, video omzetten → Afspelen),
  de setuptekst (TMDB → Metadata) en Gezondheid; Engels en Nederlands.
- Tests: de onderhoudstests verhuisd naar `SettingsPanels.test.tsx`, plus per paneel "slaat alleen eigen velden op",
  Server-pagina, navigatie met de nieuwe onderdelen en doorsturen van `/admin/arr`. Backend 580, frontend 319, cloud 128
  en app 150 tests slagen; typechecks, lint (4 bekende waarschuwingen) en builds slagen. Screenshots naar de eigenaar.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1953) en beide lockfiles bijgewerkt.
- PR #138 gemerged 12 okt; release `v0.19.53` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.54 (zwarte balken bij spoelen)

- Gemeld door de eigenaar (12 okt, screenshot): bij vooruit-/terugspoelen van een film of serie met zwarte balken
  (breder dan het scherm) zag je in die balken nog steeds de achtergrondfoto. Oorzaak: het bevroren laatste beeld
  (0.19.50) wordt met `object-contain` op een doorzichtige `<canvas>` getekend; door de lege randen scheen de nieuwe
  `<video>` met zijn `poster` (achtergrondfoto) heen. Lukte het vasthouden niet (snel twee keer spoelen), dan stond
  de foto er helemaal.
- Nu: de canvas heeft een zwarte achtergrond, en de `poster` staat alleen op de video tot het eerste beeld van de
  titel; een herstarte stream toont zwart of het laatste beeld, nooit meer de foto. `Player.tsx`.
- Test (`Player.test.tsx`, faalt op de oude code): poster vóór het eerste beeld, geen poster op oude en nieuwe stream
  na spoelen, zwarte canvas. Backend 580, frontend 319, cloud 128 en app 150 tests slagen; typechecks, lint (4
  bekende waarschuwingen) en builds slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1954) en beide lockfiles bijgewerkt.
- PR #139 gemerged 13 okt; release `v0.19.54` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.55 (app alleen via het Vidalune-account)

- Gemeld door de eigenaar (13 okt, screenshot): de app toonde nog "Server: Vidalune · <eigen domein>" en "Vidalune 0.19.6".
  Oorzaak: zijn app was in de 0.19.6-tijd met een ingetypt adres gekoppeld; de app hield dat adres vast en sloeg de
  serverversie alleen bij het koppelen op. Wens eigenaar: "Ik wil dat de persoon nooit een url/domein in kan vullen";
  akkoord om het nu te doen, "omdat niemand Vidalune op dit moment gebruikt".
- De app opent servers alleen nog via het Vidalune-account: het adresscherm (`connect.tsx`), het linkje "Adres invullen"
  en het eigen serverinlogscherm (`sign-in.tsx`, wachtwoord/code) zijn weg. Uitgenodigde kijkers zien de server ook in
  hun accountlijst, dus niemand heeft een adres nodig.
- Een oude sessie zonder account (`cloudServerId` leeg) wordt bij de start vergeten (`keepsSession` in
  `app/src/lib/start.ts`): de app vraagt één keer het account en verbindt daarna zelf. Kijkvoortgang staat op de server.
- Naam en versie van de server worden bij elke start opgehaald (`/api/server/info`, `withServerInfo`). Accountscherm en
  serverlijst tonen geen adressen meer; "afgemeld"-melding staat nu op het accountscherm.
- Gevolg (besproken): een server die niet aan een Vidalune-account gekoppeld is, is niet meer met de app te openen; de
  website van de server zelf blijft werken. Ligt vidalune.com plat, dan blijft wie al ingelogd is kijken; alleen nieuw
  inloggen lukt dan even niet.
- Bewust laten staan: de server-API voor koppelen met code (`/api/auth/pair/*`, de websitepagina `/link`) en de
  bijbehorende hulpfuncties en tests in `app/src/lib/auth.ts` en `cloud.ts`; niet meer gebruikt door de app.
- Tests: `start.test.ts` (start altijd via account, oude sessie vergeten, naam/versie bijwerken). App 152 tests,
  typechecks, lint (4 bekende waarschuwingen) en de Android-bundel (Hermes-export) slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1955) en beide lockfiles bijgewerkt.
- PR #140 gemerged 13 okt; release `v0.19.55` gecontroleerd: APK en beide `.deb`'s aanwezig.
- Hierna (gevraagd 13 okt, nog niet bouwen tot de eigenaar het zegt): eigen cast-app (Custom Web Receiver). De eigenaar
  registreert zich in de Google Cast SDK Developer Console ($5) en zet zijn Chromecast als testapparaat; app-ID is niet
  geheim. Eerste stap: laadscherm, afspelen, spoelen, audio/ondertitels met eigen stijl, voortgang vanaf de tv.
- Vraag eigenaar (13 okt): eigen mailsysteem; uitgewerkt en gebouwd als 0.19.56 (zie daar).

## Versie 0.19.56 (mailsysteem van de accountservice)

- Op verzoek van de eigenaar ("Bouw het maar", 13 okt). Hij wil een bedrijfsmail: info@vidalune.com (ontvangen via
  Cloudflare Email Routing naar zijn Gmail) en no-reply@vidalune.com voor automatische mails via **Postmark** (SMTP).
  Besproken en afgeraden: zelf versturen vanaf de OVH-VPS (poort 25, PTR, reputatie, onderhoud). Postmark-account stond
  bij het bouwen nog op "deactivated" (eigenaar mailt hun support). De eigenaar deelde per ongeluk een servertoken in een
  screenshot: geadviseerd het te vervangen.
- Accountservice (`cloud/`): SMTP via `nodemailer` (10.0.11, exact vastgezet). Wens eigenaar: "Ik wil niks in een .env of
  iets dergelijks" → instellen in het **Control Center > Infrastructuur > Mail** (server, poort, STARTTLS/TLS, gebruiker,
  wachtwoord/token write-only, afzender, headers; knop "Postmark invullen", "Testmail sturen", "Uitzetten"), opgeslagen
  in `service_settings` (net als OpenSubtitles), vóór opslaan gecontroleerd bij de SMTP-dienst. Wie opslaat, telt als
  bevestigd (geen buitensluiten). `SMTP_*`/`MAIL_FROM`/`MAIL_HEADERS` in de omgeving blijven een optionele terugval.
  Zonder instellingen wordt niets verstuurd en werkt alles als voorheen. Versturen op de achtergrond met drie pogingen; mislukt: alleen het onderwerp in de log.
- Mails (Engels/Nederlands, tekst + eenvoudige HTML zonder afbeeldingen of tracking, `cloud/src/mail.ts`):
  - e-mailadres bevestigen na aanmelden (2 dagen, opnieuw sturen op de accountpagina);
  - wachtwoord vergeten (1 uur; zelfde antwoord voor onbekende adressen; daarna overal afgemeld, adres telt als bevestigd);
  - een door de CEO aangemaakt account (zonder wachtwoord) wordt alleen nog overgenomen via een link naar dat adres;
  - e-mailadres wijzigen (met wachtwoord; wijzigt pas na de link op het nieuwe adres, 1 dag; het oude adres krijgt bericht);
  - wachtwoord wijzigen (met huidig wachtwoord; andere apparaten afgemeld; melding per mail).
- **Bug 8 uit de audit is hiermee dicht** zodra mail aanstaat: de rechten van `ADMIN_EMAILS`/`CEO_EMAILS` gelden alleen
  voor een account met bevestigd adres, en overnemen van een CEO-account kan alleen via de mail. Bestaande accounts met
  een wachtwoord tellen als bevestigd (migratie `0016_email`), dus het CEO-account van de eigenaar blijft werken.
- Links zijn eenmalig, alleen de hash staat in de database (`email_tokens`), het token staat na `#` in de link. Limiet:
  hooguit 3 mails per adres per 10 minuten. Zod en autorisatie op elk endpoint.
- Accountpagina (`cloud/web/account.js`): "Wachtwoord vergeten?", pagina's `/reset`, `/verify`, `/email`, melding
  "Bevestig je e-mailadres" met opnieuw sturen, en een blok Account (e-mailadres en wachtwoord wijzigen). In de browser
  doorgeklikt (aanmelden, bevestigen, vergeten, nieuw wachtwoord); screenshots naar de eigenaar.
- App: "Wachtwoord vergeten?" opent de pagina op vidalune.com; aanmelden voor een klaargezet account meldt dat de link
  per mail komt. Taal van de mail volgt de app.
- Nog niet: uitnodigingen per mail versturen (nu een link om te kopiëren) en meldingen zoals "server offline".
- Tests: `cloud/test/mail.test.ts` (26, waarvan 8 voor het Control Center: alleen CEO, controle en write-only wachtwoord,
  weigering, wachtwoord houden/vragen, foute header/afzender, testmail, voorrang op omgeving, uit; verder: bevestigen, verlopen, opnieuw sturen, limiet, rechten pas na bevestigen, zonder
  mail als voorheen, overnemen via mail, vergeten/reset/eenmalig/verlopen/geschorst, wachtwoord en e-mail wijzigen,
  bezet adres, mailer-pogingen, escaping, instellingen, headers) en een app-test. Cloud 154, app 153 tests; alle
  typechecks, lint (4 bekende waarschuwingen) en de cloud-build slagen.
- Door de eigenaar te doen na de release: in Postmark het domein vidalune.com toevoegen en de DKIM- en Return-Path-records
  in Cloudflare zetten (DNS only); DMARC-record; nieuwe servertoken; daarna in het Control Center > Mail invullen,
  testmail sturen, en een test: aanmelden met een eigen adres en de mail controleren.
- PR #141 gemerged 13 okt; release `v0.19.56` gecontroleerd: APK en beide `.deb`'s aanwezig. Stappenplan voor Postmark, Cloudflare en het
  Control Center naar de eigenaar gestuurd.

## Versie 0.19.57 (mail-instellingen: gebruikersnaam verborgen en juiste logregel)

- Gemeld door de eigenaar (13 okt, screenshots): "het lijkt alsof de gegevens niet opslaat". De instellingen waren wél
  opgeslagen (status "Aan"), maar de startregel in de log zei "Mail: not set up": die keek alleen naar `SMTP_HOST` in de
  omgeving, niet naar het Control Center. Ook stond het Postmark-token voluit in het veld Gebruikersnaam (bij Postmark is
  de gebruiker ook het token) en daarmee in de chat; geadviseerd een nieuw token te maken. Wens: "Bouw het maar".
- Log: bij het starten en na elke wijziging in het Control Center (opslaan of uitzetten) een regel met waar de mail heen
  gaat, zonder gebruiker of wachtwoord (`MailSettings.describe`, `app.mailStatus()`).
- Gebruikersnaam is net als het wachtwoord write-only: de API geeft alleen `hasUser`/`userHint` (laatste vier tekens),
  het veld is leeg met die hint; leeg laten houdt de opgeslagen gebruiker voor dezelfde server.
- Tests: weergave bevat het token nergens, leeg laten houdt gebruiker en wachtwoord (andere server niet), logregel.
  Cloud 156 tests; typechecks, lint (4 bekende waarschuwingen) slagen; in de browser gecontroleerd.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1957) en beide lockfiles bijgewerkt.
- PR #142 gemerged 13 okt; release `v0.19.57` gecontroleerd: APK en beide `.deb`'s aanwezig. Door de eigenaar te doen: nieuw
  Postmark-token maken, bijwerken (`docker compose pull && docker compose up -d`), token opnieuw invullen in Control
  Center > Mail en een testmail sturen.

## Versie 0.19.58 (één lijst op Aanvragen en Optimalisatie)

- Op verzoek van de eigenaar (14 okt, "geen les vandaag, gewoon maken"; screenshot "ziet er nog steeds slecht uit").
- Aanvragen: een beheerder zag "Jouw aanvragen" en daaronder "Alle aanvragen" (met annuleren), dus zijn eigen aanvragen
  twee keer. Nu ziet een beheerder één lijst (alle aanvragen, met naam, status en annuleren; de titel opent de pagina);
  een gewone gebruiker houdt zijn eigen lijst. `frontend/src/pages/Requests.tsx`.
- Beheer > Optimalisatie: de gekozen titel toonde zijn kopie met voortgang, Stop en prullenbak, en de wachtrij eronder
  nog een keer. Nu staat bovenaan alleen kiezen en starten (met "In de wachtrij hieronder: <status>"); voortgang, Stop
  en Verwijderen alleen in de wachtrij. Titels kiezen gaat met kaartjes met poster (of still bij een aflevering) in
  plaats van een dropdown; de gekozen titel blijft klein zichtbaar met "Andere titel". `Optimization.tsx`,
  `OptimizationControls.tsx` (compact).
- Tests: beheerder ziet één lijst met links en zonder `/api/seerr/requests`; status van een gekozen bestand maar één
  keer (één Stop, één prullenbak, één voortgangsbalk; faalt op de oude code); kiezen via kaartjes. Frontend 321 tests,
  typecheck en lint (4 bekende waarschuwingen) slagen. Screenshots naar de eigenaar.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1958) en beide lockfiles bijgewerkt.
- PR #143 gemerged 14 okt op verzoek van de eigenaar ("Merge het maar"); release `v0.19.58` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.59 (metadata via vidalune.com voor iedereen)

- Op verzoek van de eigenaar ("Bouw het", 14 okt), na "iedereen moet gewoon gebruik kunnen maken van de metadata".
  Lokaal gebouwd terwijl 0.19.58 (PR #143) nog open stond; pas pushen na merge en complete release van 0.19.58.
- Accountservice (`cloud/src/tmdb.ts`): `POST /api/tmdb` voor gekoppelde servers (alleen met account; anders 403),
  met één TMDB-sleutel uit **Control Center > Infrastructuur > TMDB** (write-only, gecontroleerd bij TMDB, in
  `service_settings`). Alleen de vragen die Vidalune stelt (zoeken film/serie, details met credits/external_ids/
  translations, seizoen, vertalingen, video's) met hun bekende parameters (Zod, strikt); al het andere 400.
  Antwoorden een dag bewaard in `tmdb_cache` (migratie `0017_tmdb_cache`; 404 een uur), gelijktijdige gelijke
  vragen één keer naar TMDB, maximaal 40 per seconde en 8 tegelijk, wachtrij max. 2000 (daarna 503). Per server
  6000 vragen per uur. Afbeeldingen gaan niet via vidalune.com. De heartbeat meldt `tmdb: true/false`.
- Server (`backend/src/services/tmdb.ts`): `via` = eigen sleutel > vidalune.com (gekoppeld en aan) > niets. Het
  antwoord is dat van TMDB zelf (status en JSON), dus de rest werkt ongewijzigd. Wordt het beschikbaar (na koppelen
  of als de CEO de sleutel zet), dan worden de bibliotheken gescand voor ontbrekende metadata. Beheer > Metadata en
  het dashboard tonen "via vidalune.com"; meldingen en Setup noemen koppelen als eerste weg.
- TMDB-vermelding (verplicht bij hun API): op het accountscherm van de website, in de app (Over de app) en in de
  footer van vidalune.com. Alleen tekst: het officiële TMDB-logo kon hier niet gedownload worden (netwerk);
  eigenaar kan het logo later aanleveren (themoviedb.org/about/logos-attribution).
- Licentie: gratis TMDB-sleutel is voor niet-commercieel gebruik; de eigenaar verdient er nu niets aan. Opnieuw
  bekijken bij betaalde abonnementen.
- Tests: `cloud/test/tmdb.test.ts` (6, van begin tot eind met de echte servercode: niet gekoppeld/geen sleutel,
  sleutel nooit zichtbaar, foute sleutel geweigerd, hergebruik van antwoorden, 404 als TMDB-404, alleen toegestane
  vragen, vaste cachesleutel, alleen CEO, eigen sleutel eerst zonder vidalune.com, uitzetten) en frontend (Metadata
  "via vidalune.com" en de uitleg zonder sleutel of koppeling). Backend 580, frontend 323, cloud 162, app 153 tests;
  alle typechecks en lint (4 bekende waarschuwingen) slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1959) en beide lockfiles bijgewerkt.
- Na de release door de eigenaar: in het Control Center > TMDB zijn TMDB-sleutel invullen (themoviedb.org >
  Instellingen > API), dan op een gekoppelde server zonder eigen sleutel Beheer > Metadata bekijken.
- PR #144 gemerged 14 okt op verzoek van de eigenaar; release `v0.19.59` gecontroleerd: APK en beide `.deb`'s aanwezig.
- Na de release (14 okt): de eigenaar zette de TMDB-sleutel in het Control Center; het werkte pas na de volgende
  heartbeat (tot 5 minuten). Daarna: "Ja hij doet het nu".

## Versie 0.19.60 (metadata via vidalune.com meteen)

- Wens eigenaar (14 okt): "het moet wel instant, want als iemand daar op moet wachten is ook niet heel fijn".
- Opent een beheerder Beheer > Metadata (instellingen) of het dashboard op een gekoppelde server zonder eigen sleutel
  die nog geen metadata via vidalune.com krijgt, dan vraagt de server het meteen na (`CloudService.refreshTmdb`:
  hooguit eens per 30 seconden, de pagina wacht hooguit 3 seconden). Wordt het zo beschikbaar, dan start meteen de
  scan voor ontbrekende metadata, net als na een heartbeat.
- Test (`cloud/test/tmdb.test.ts`): meteen weten na het zetten van de sleutel, niet vaker dan eens per 30 seconden.
  Backend 580, cloud 163 tests; typecheck en lint (4 bekende waarschuwingen) slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1960) en beide lockfiles bijgewerkt.
- PR #145 gemerged 14 okt op verzoek van de eigenaar; release `v0.19.60` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.61 (technische info ingeklapt)

- Op verzoek van de eigenaar (15 okt): "Doe ingeklapt maar dan kan iedereen het nog wel gewoon zien".
- Filmpagina: Audio en Ondertitels blijven zichtbaar; "Technisch" (codec, bitrate, container, grootte, bestand,
  vervangen) en "Afspelen op dit apparaat" staan achter de knop "Technische info", standaard dicht, voor iedereen
  te openen. De afspeelcontrole (`/api/media/:id/playback`) wordt pas gedaan als iemand hem opent.
  `MediaInfo` (audio, ondertitels) en nieuw `TechnicalInfo` in `MediaInfo.tsx`; `MovieDetail.tsx`.
- Tests: standaard dicht en geen afspeelcontrole tot openen, een gewone gebruiker kan hem openen en sluiten (faalt
  op de oude code); bestaande tests openen eerst de knop. Frontend 325 tests, alle typechecks, lint (4 bekende
  waarschuwingen) en de frontend-build slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1961) en beide lockfiles bijgewerkt.
- PR #146 gemerged 15 okt op verzoek van de eigenaar; release `v0.19.61` gecontroleerd: APK en beide `.deb`'s aanwezig.

## Versie 0.19.62 (verwijzing per catalogusrij)

- Op verzoek van de eigenaar (15 okt): elke catalogusrij op Home krijgt een verwijzing, zoals in Seerr.
- De titel van de rij is een link, met "Alles bekijken" ernaast (`Shelf` met `moreHref`; geldt ook voor de
  bibliotheekrijen die al "Alles bekijken" hadden). `rowHref` in `Discover.tsx`: genrerij → genrepagina
  (`/genres?scope=seerr&kind=…&genre=…`), Populaire films/series → Films/Series met bron Seerr, Trending en
  Binnenkort → nieuwe pagina `/discover/:row` (`DiscoverRow.tsx`: raster dat bij scrollen bijlaadt; meldingen voor
  Seerr niet gekoppeld, leeg en fout; onbekende rij geeft 404). Engels en Nederlands. De Android-app is niet veranderd.
- Tests: titel en "Alles bekijken" verwijzen en openen de pagina (faalt op de oude code), elke rij heeft een adres,
  de nieuwe pagina (titel, openen, Seerr uit, leeg, onbekende rij). Frontend 331 tests, alle typechecks, lint (4
  bekende waarschuwingen) en de frontend-build slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1962) en beide lockfiles bijgewerkt.
- PR #147 gemerged 15 okt op verzoek van de eigenaar; release `v0.19.62` gecontroleerd: APK en beide `.deb`'s aanwezig. Op `main`
  faalden CI (`app`) en het Docker-image eenmalig op een npm-netwerkfout (ECONNRESET) en slaagden na één herstart.
- Eigen cast-speler: de eigenaar maakt in de Google Cast SDK Developer Console een **Custom Receiver** aan (15 okt),
  met Receiver URL `https://cast.vidalune.com/` (wens eigenaar). App-ID: `920BF057` (niet geheim; vervangt later
  `CC1AD845` in `frontend/src/lib/cast.ts` en `app/app.json`). Testapparaat (Chromecast woonkamer) staat op
  "Ready For Testing"; app nog niet publiceren tot de speler af is. `cast.vidalune.com` valt onder de wildcard `*.vidalune.com`
  (DNS en Nginx Proxy Manager): de eigenaar hoeft niets in te stellen. De accountservice bedient die host. Nog niet bouwen tot hij het zegt.

## Versie 0.19.63 (eigen cast-speler)

- Op verzoek van de eigenaar ("Bouw de cast functie", 15 okt). Lokaal gebouwd terwijl 0.19.62 (PR #147) nog open
  stond; pas pushen na merge en complete release van 0.19.62.
- **Cast-speler op `cast.vidalune.com`** (`cloud/web/cast/`, Google Cast app-ID `920BF057`): Google's receiver
  framework (CAF v3, `<cast-media-player>`) in Vidalune-kleuren met het Vidalune-logo bij het starten. HLS-titels
  krijgen fMP4 als segmentsoort (onze HLS is init.mp4 + .m4s). De accountservice serveert op die host alleen deze
  bestanden (geen accountpagina's of API), met `frame-ancestors 'none'`; `cast` is geen relay-adres meer (RESERVED).
- **De tv bewaart zelf de voortgang** (`progress.js`): elke 10 s tijdens afspelen, meteen bij pauze, stop, einde
  of een andere titel, alleen als de titel echt speelde (een geopende maar niet gestarte titel houdt zijn
  hervatpunt). Website en app geven in `customData` het adres `POST /api/cast/progress?cast=<token>` mee, met
  offset en lengte. De server accepteert dat alleen met het cast-token van een cast-sessie (niet het
  direct-afspeeltoken van de browser), alleen voor dat bestand en die gebruiker (`castPath` → `'progress'`,
  CORS-voorvraag, geen CSRF-weigering voor cast-tokens). Lost het oude probleem op dat voortgang wegviel als de
  telefoon op slot ging of de pagina dicht was.
- Website en app gebruiken `920BF057` in plaats van Google's `CC1AD845`. De speler-zijde (afstandsbediening,
  ondertitelstijl, audio) is ongewijzigd.
- Bewust niet in deze stap: eigen bediening op de tv, intro/aftiteling overslaan, volgende aflevering met
  aftellen, eigen laadscherm met achtergrondfoto. Geen strenge CSP op de cast-pagina (niet op een echte Chromecast
  te testen hier).
- Tests: backend (tv slaat voortgang op voor dat bestand en die gebruiker; geen token, browsertoken, GET, foute
  waarden en andere routes geweigerd; CORS-voorvraag), cloud (cast-host serveert alleen de speler, robots, 404 voor
  de rest, geen relay; voortgangslogica: alleen https, positie/lengte/einde, elke 10 s, niet voor niet-gestarte
  titel, doorgaan na fout), frontend (app-ID en `customData`), app (`customData` en app-ID in `app.json`).
  Backend 581, frontend 331, cloud 168, app 154 tests; alle typechecks, lint (4 bekende waarschuwingen) en builds
  slagen.
- Door de eigenaar te testen (testapparaat staat klaar): na de release casten vanuit de website (Chrome) en de
  app; logo bij starten, afspelen, spoelen, audio/ondertitels, en voortgang na het vergrendelen van de telefoon.
  Werkt het, dan in de Cast Developer Console op **Publish** klikken: tot dan kunnen alleen testapparaten casten.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1963) en beide lockfiles bijgewerkt.
- Eigenaar (15 okt, voor het slapengaan): "als alles groen is mag je mergen, je hebt mijn toestemming" (voor 0.19.63).
- PR #148 gemerged 15 okt met die toestemming (alle checks groen); release `v0.19.63` gecontroleerd: APK en beide `.deb`'s
  aanwezig, accountservice-image (met `cast.vidalune.com`) gebouwd. Nu door de eigenaar: accountservice en server
  bijwerken, nieuwe APK installeren, casten testen; werkt het, dan **Publish** in de Cast Developer Console.
- 16 okt: als testapparaat bleef de Chromecast onzichtbaar (ook na een echte herstart, serienummer klopte). Daarom
  gepubliceerd: in de console sender-gegevens toegevoegd (Android `com.vidalune.app`, Chrome
  `https://app.vidalune.com`) en op **Publish** geklikt. Les: "Opnieuw opstarten" via stand-by herstart niet;
  controleer de bedrijfstijd onder Instellingen > Systeem > Over. Casten nog door de eigenaar te testen.

## Versie 0.19.64 (castknop rechtsboven)

- Op verzoek van de eigenaar (16 okt, screenshot van de speler zonder castknop): de castknop al tonen zodra iemand de app
  opent, rechtsboven op de rij van het Vidalune-logo, en op de website in de speler.
- Website: de knop stond onderin en verscheen pas als Chrome al een Chromecast had gevonden (`available`); daarom zag de
  eigenaar hem niet. Nu rechtsboven in de bovenbalk van de speler, zodra de browser kan casten (`supported`, de Cast-SDK
  is geladen); de lijst van Chrome zoekt zelf. Geen Chromecast op het netwerk: melding "geen Chromecast gevonden op dit
  netwerk". Elke nieuwe poging wist de vorige fout, zodat dezelfde melding opnieuw verschijnt.
- App: gedeelde `CastIcon` (`app/src/components/CastIcon.tsx`, onzichtbare native knop + eigen icoon, accentkleur als er
  een Chromecast verbonden is) op het beginscherm naast het logo en in de speler. Verbonden vanaf het beginscherm: de
  eerstvolgende titel die opent speelt op de tv (de speler deed dat al bij een bestaande sessie).
- Tests: web (knop zonder gevonden Chromecast, melding bij geen Chromecast; knop rechtsboven en maar één keer, faalt op
  de oude code). Het beginscherm van de app heeft geen testomgeving (React Native); op de telefoon testen.
  Frontend 333 en app 154 tests; typechecks en lint (bekende waarschuwingen) slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1964) en beide lockfiles bijgewerkt.
- PR #149 gemerged 16 okt (eigenaar: "Alles is groen"); release `v0.19.64` gecontroleerd: APK en beide `.deb`'s aanwezig.
- Na de release (16 okt): de castknop duwde het afspeellabel ("Remux · Audio → AAC") naar het midden van de bovenbalk
  (twee keer `ml-auto`). Opgelost in 0.19.65.
- Opgelost (16 okt): na Publish de Chromecast nog een keer met de stekker herstarten; daarna verscheen hij en werkt
  casten ("Hij doet het"). Eerdere stand: na het publiceren toonde de app de Chromecast niet (YouTube wel, dus het netwerk is in orde);
  Chrome geeft `invalid_parameter`/`session_error`, Brave ondersteunt Cast niet. `cast.vidalune.com` laadt goed (logo
  en laadcirkel). Wacht op de eigenaar: kiest hij de Chromecast in Chrome, wat toont de tv, en een screenshot van de
  Cast Developer Console (status en Edit). Ook te verbeteren: `session_error` zonder apparaten als "geen Chromecast
  gevonden" melden.

## Versie 0.19.65 (casten: verbinden zichtbaar, hervatten, donkere tv, meteen de besturing)

- Gemeld door de eigenaar (16 okt, foto van de tv) na de eerste echte cast:
  1. Nergens te zien dat er verbonden wordt. Nu: website toont "Verbinden met de Chromecast…" in de speler en een
     draaiend icoon in de castknop (`connecting` in `useCast`: Cast-status CONNECTING of `start()` bezig, tot de tv
     de titel heeft). App: balk "Verbinden met de Chromecast…" boven elk scherm en draaiend icoon in `CastIcon`
     (`CastStatusBar`, gedeelde status `app/src/lib/castStatus.ts`), en "Starten op de tv…" op de afstandsbediening.
  2. De tv begon bij het begin. App: bij een al verbonden Chromecast laadde de speler en castte direct met positie 0;
     nu start de tv op het hervatpunt (`castStartAt`). Website: casten vóórdat er iets speelde (laden of "hervatten?")
     gebruikt het hervatpunt in plaats van 0.
  3. Na verbinden werd de tv wit (Google's tussenscherm; de lichte letters van het logo verdwenen). Nu zijn alle
     schermen donker (`--background`, `--logo-background`, `--splash-background` in `cast.css`).
  4. App: een titel openen tijdens casten toonde eerst de film liggend en draaide dan terug. Nu opent de speler meteen
     rechtop als afstandsbediening (`playerScreenState.enter(cast)`), en speelt de telefoon niets; valt de Chromecast
     weg voordat hij de titel had, dan speelt de telefoon hem alsnog.
- Ook: de castknop duwde het afspeellabel naar het midden (opgelost), en `session_error` zonder gevonden apparaten
  meldt nu "geen Chromecast gevonden op dit netwerk".
- Tests: frontend (label rechts, start op hervatpunt, verbindingsmelding, `connecting` in de hook, `session_error`),
  cloud (donkere schermen in `cast.css`), app (`castStatus`, `castStartAt`, scherm rechtop bij casten). Het
  afspeelscherm van de app zelf heeft geen testomgeving; op de telefoon testen. Frontend 337, app 159, cloud 168
  tests; typechecks, lint (4 bekende waarschuwingen) en de frontend-build slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1965) en beide lockfiles bijgewerkt.
- PR #150 gemerged 16 okt op verzoek van de eigenaar ("Merge het maar"; alle checks groen); release `v0.19.65` gecontroleerd: APK en beide `.deb`'s aanwezig. Eigenaar heeft bijgewerkt; nog te testen op tv en telefoon.

## Versie 0.19.66 (eigen donker scherm op de tv, hervatpunt blijft bij casten)

- Gemeld door de eigenaar (16 okt, na het bijwerken naar 0.19.65): de tv is na verbinden nog steeds wit. Het image van
  de accountservice was wel gebouwd; Google's speler negeert de kleurvariabelen op dat tussenscherm. Nu ligt er een
  eigen donker scherm met het Vidalune-logo en een laadcirkel over (`#splash` in `cloud/web/cast/index.html`), zichtbaar
  zolang de tv niet speelt (`showsSplash` in `screen.js`: niet bij PLAYING, PAUSED of BUFFERING); `receiver.js` werkt het
  bij via `MEDIA_STATUS` en elke seconde.
- Tests: `showsSplash` per spelerstatus, de pagina bevat het scherm en `screen.js` wordt geserveerd. Cloud-tests,
  typecheck en lint slagen. Op de echte tv te bevestigen.
- Gemeld door de eigenaar (16 okt, na 0.19.65): na casten verdwijnt een film/serie uit "Verder kijken" terwijl hij niet
  klaar is. "Verder kijken" toont alleen titels vanaf 30 s en onder 90 %. Als de tv eerst aan het begin van de stream
  speelt (Google's speler kan de starttijd negeren), slaan tv, website en app een paar seconden op en is het
  hervatpunt weg. Nu: de tv slaat pas op als hij binnen 15 s van het gevraagde startpunt is (`ProgressSaver.start(target,
  startAt)`, `START_SLACK_SEC`), en zoekt na het laden zelf naar dat punt als hij ervoor begon (`PLAYER_LOAD_COMPLETE`).
  Website (`settled` in `useCast`) en app (`castSettled`) sturen de tv-positie ook pas door als de tv er is; daarna
  blijft terugspoelen gewoon opgeslagen. Exacte oorzaak op de tv nog te bevestigen.
- Gevraagd door de eigenaar (16 okt): `cast.vidalune.com` afschermen zodat mensen het niet zomaar kunnen openen. Nu
  krijgt alleen een apparaat met `CrKey/` in de User-Agent (Chromecast, Google TV, tv's met Chromecast ingebouwd) de
  speler; een browser krijgt 404 "Not found" (`serveCast` in `cloud/src/app.ts`). Na te bootsen door de User-Agent te
  vervalsen, maar er staat niets geheims: afspelen kan alleen met de cast-link met token die de zender meegeeft.
- Tests: cloud (geen opslag voor het startpunt, wel daarna; browser 404, Chromecast 200), frontend (`settled` in de hook), app (`castSettled`).
  Frontend 338, app 160, cloud 170 tests; typechecks, lint (4 bekende waarschuwingen) en de frontend-build slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1966) en beide lockfiles bijgewerkt.
- PR #151 gemerged 16 okt op verzoek van de eigenaar ("Merge het maar"; alle checks groen); release `v0.19.66` gecontroleerd: APK en beide `.deb`'s aanwezig. Op de tv te testen.
- Eigenaar meldt zich aan bij de Google Play Console (16 okt); Play Store staat in de planning na de tv-app.

## Versie 0.19.67 (app-bundel voor de Play Store)

- Op verzoek van de eigenaar (16 okt, "bouw het eerst"): hij maakt in de Play Console een interne testrelease
  (app `com.vidalune.app`, kosteloos) en heeft een `.aab` nodig die met een uploadsleutel is ondertekend.
- `android.yml`: met de secrets `ANDROID_UPLOAD_KEYSTORE` (base64 van de `.jks`), `ANDROID_UPLOAD_STORE_PASSWORD`,
  `ANDROID_UPLOAD_KEY_ALIAS` en `ANDROID_UPLOAD_KEY_PASSWORD` bouwt hij na de APK ook `bundleRelease`, ondertekend
  via `-Pandroid.injected.signing.*` (alleen die Gradle-run, `android/` blijft ongewijzigd), weigert een bundel met
  de debugsleutel en hangt `vidalune-<versie>.aab` aan de release. Zonder sleutel: waarschuwing, geen bundel.
- De APK houdt zijn eigen (Expo-debug)handtekening, zodat bestaande installaties gewoon bijwerken. Play-versie en
  GitHub-APK kunnen niet over elkaar heen; wie wisselt, verwijdert eerst de app.
- Niet lokaal te testen (geen Android SDK); bevestigt zich in de release-run. Door de eigenaar: sleutel maken en de
  vier secrets zetten vóór de merge.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1967) en beide lockfiles bijgewerkt.
- De eigenaar zette de vier secrets; PR #152 gemerged 16 okt op zijn verzoek ("merge het maar", alle checks groen).
  Release `v0.19.67` gecontroleerd: APK, beide `.deb`'s en `vidalune-0.19.67.aab` (de run weigert een bundel met de
  debugsleutel, dus hij is met de uploadsleutel ondertekend). De eigenaar uploadt het `.aab` in de Play Console.

## Versie 0.19.68 (geen TMDB-sleutel en ondertitelinstellingen meer in Beheer)

- Op verzoek van de eigenaar (16 okt, screenshot van Beheer > Metadata): "Deze optie mag wel weg want alles gaat via de
  relay, eigenlijk haal de ondertiteling en tmdb pagina allebij weg maar laat ze allebij gewoon werken".
- Beheer > Metadata: geen sleutelveld en geen status meer; alleen metadatataal en volwassen titels (die bepalen nog
  wat er opgehaald wordt) en de lijst met na te kijken titels. Een melding verschijnt alleen als er geen metadata
  binnenkomt: niet gekoppeld (met link "Server koppelen") of vidalune.com even niet bereikbaar.
- Beheer > Afspelen: het blok "Ondertitels online" is weg; online ondertitels werken zodra de server gekoppeld is.
- Setup: geen TMDB-sleutelveld meer. De server zelf is ongewijzigd: `TMDB_API_KEY` in de omgeving en een eerder
  opgeslagen sleutel werken nog (gaan voor vidalune.com), maar er is geen veld meer voor. README bijgewerkt.
- Tests: Metadata zonder sleutelveld, melding bij niet gekoppeld en bij vidalune.com plat, taal opslaan; Afspelen
  zonder ondertitelblok en zonder `/api/admin/online-subtitles`; Setup zonder sleutelveld. Frontend 338 tests,
  typecheck, lint (4 bekende waarschuwingen) en de frontend-build slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1968) en beide lockfiles bijgewerkt.
- Ook in deze versie (16 okt, de Play Console vraagt om een privacybeleid): **vidalune.com/privacy** (Engels en
  Nederlands, `privacyPage` in `cloud/src/site.ts`), gelinkt in de footer en in de sitemap; niet op app.vidalune.com.
  Volgt de code: wat de accountdienst bewaart (schema), de app (geen reclame, analyse of tracking), gebruikte diensten
  (TMDB, OpenSubtitles, Postmark, OVHcloud, Cloudflare, YouTube bij trailers), bewaartermijn en verwijderen via
  Mijn servers > Account verwijderen. Contact info@vidalune.com. Test in `cloud/test/install.test.ts`; cloud 171 tests.
- Ook in deze versie (16 okt, wens eigenaar: "Maak een functie want anders moet ik de hele tijd die demo versie draaien";
  daarna "Zorg ook dat de functie achteraf te bewerken is"): **Seerr per gebruiker**. Beheer > Gebruikers, bij toevoegen
  en bewerken: "Ziet Seerr en mag films en series aanvragen" (standaard aan; beheerders altijd). Uit: `/api/seerr` geeft
  `enabled: false` (website en app verbergen dan rijen, zoeken buiten de bibliotheek, Aanvragen) en de andere
  `/api/seerr/*`-routes geven 403 zonder Seerr te vragen. Kolom `users.seerr_access` (migratie `0028_seerr_access`), Zod,
  auditlog ("Seerr off/on"), label "Geen Seerr" in de lijst. Voor het Play-beoordelingsaccount: eigen demobibliotheek,
  bibliotheektoegang alleen daartoe en Seerr uit. Tests: backend (uit/aan, alle routes 403, niets naar Seerr, beheerder
  altijd, gebruiker kan het zelf niet aanzetten), frontend (bewerken en later weer aan, label, niet voor beheerders).
  Backend 582, frontend 341, cloud 171 tests; typechecks en lint (4 bekende waarschuwingen) slagen.
- PR #153 gemerged 16 okt op verzoek van de eigenaar ("Merge het maar", alle checks groen); release `v0.19.68`
  gecontroleerd: APK, beide `.deb`'s en `.aab` aanwezig.
- 16 okt: `tester@example.com` verscheen in het Control Center; waarschijnlijk de pre-launch-robot van Google Play.

## Versie 0.19.69 (Control Center overzichtelijker)

- Eigenaar (16 okt): "Heel control center moet aangepast worden want het is niet echt overzichtelijk nu"; punten 1
  (klantenlijst), 2 (overzicht) en 3 (indeling) kloppen; vier voorbeeldschermen (Overzicht, Klanten, Toegang, Relays):
  "Neem de rest in dezelfde style mee".
- Overzicht: bovenaan "Aandacht nodig" met per punt een link (relay offline, bijna aan quotum, DNS bijna vol, mail/
  TMDB/ondertitels niet ingesteld, toegang loopt binnen 7 dagen af), anders "Alles in orde". Daaronder vier panelen:
  klanten, toegang per soort (balken en meter), relays en netwerkcapaciteit (gebruik nu en DNS), en recente activiteit.
  Geen dubbele cijfers meer.
- Klanten: kaarten (totaal met "N niet bevestigd", actief, toegang loopt binnen 30 dagen af), zoeken, filters op status
  (ook "Niet bevestigd") en soort toegang, sorteren op kolomkop, label per klant en een menu per rij (openen, toegang
  geven, verlengen, blokkeren). `GET /api/ceo/customers` geeft `summary` (over alle klanten, los van zoeken) en per
  klant `verified` (alleen als mail aanstaat telt een onbevestigd adres).
- Toegang: kaarten (totaal, verdeling als ring met legenda, loopt binnen 30 dagen af), melding dat betalingen nog met de
  hand gaan, zoeken in de browser, filters, menu per rij. Relays: kaarten met labels en relaykaarten met gebruik.
  Mail, TMDB, Ondertitels en Community: statuskaart bovenaan en het formulier als paneel "Instellingen".
- Zoekveld in de bovenbalk (naar Klanten). Mobiel: kaarten onder elkaar, tabellen schuiven opzij.
- Tests: cloud (samenvatting, onbevestigd alleen met mail, afloop binnen 30 dagen) en het paneel (aandachtspunten en
  links, alles in orde, kaarten en label "Niet bevestigd", filter via de server, rijmenu zonder de klant te openen,
  toegang: ring, betalingsmelding, zoeken zonder nieuw verzoek). Cloud 177 tests; typechecks, lint (4 bekende
  waarschuwingen) slagen. Screenshots pc en mobiel naar de eigenaar.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1969) en beide lockfiles bijgewerkt.
- PR #154 gemerged 16 okt met toestemming van de eigenaar ("als alles groen is mag je het mergen"; alle checks groen);
  release `v0.19.69` gecontroleerd: APK, beide `.deb`'s en `.aab` aanwezig, accountservice-image gebouwd.
- Play Console (door de eigenaar): privacybeleid-URL `https://vidalune.com/privacy`; verwijder-URL voor gegevens
  `https://vidalune.com/account`. Inloggegevens voor de beoordeling: een testaccount met toegang tot een server (pas
  nodig voor een gesloten test of productie).

## Versie 0.19.70 (app automatisch naar de Play Store)

- Vraag eigenaar (17 okt): moet elke release naar de Play Store? Nee, alleen als de app verandert. Daarna: "Bouw het
  maar" (automatisch uploaden).
- `android.yml`: met de secret `PLAY_SERVICE_ACCOUNT_JSON` (JSON-sleutel van een Play Console-serviceaccount, alleen
  rechten voor deze app en testreleases) gaat het `.aab` na een release naar de **interne test**, alleen als de app
  sinds de vorige release veranderd is (`.github/scripts/app-changed.sh`: alles in `app/`, behalve alleen het
  versienummer). Productie nooit vanuit CI. Zolang Google de app nog niet beoordeeld heeft, neemt Play van buitenaf
  alleen een concept aan: dan valt hij terug op `draft` met een waarschuwing (uitrollen in de Play Console). Uploaden
  is de laatste stap, dus de release (APK, `.deb`'s, `.aab`) is ook compleet als het mislukt. Handmatig: workflow
  "Android app" starten met `play_store` aan. Actie `r0adkll/upload-google-play` vastgezet op v1.1.3 (commit-SHA).
- Zonder secret: alleen een melding, verder zoals voorheen.
- Gecontroleerd: `app-changed.sh` op echte tags (0.19.64→65 en 65→66 ja; 66→67, 67→68, 68→69 nee); YAML geldig;
  typechecks, app 160 tests en versietests slagen. De upload zelf is pas in de release-run te zien.
- Deze versie verandert de app niet, dus stuurt zelf niets naar Play; testen kan met een handmatige run.
- Door de eigenaar vóór de merge: serviceaccount aanmaken en de secret zetten (stappen in de chat).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1970) en beide lockfiles bijgewerkt.
- De eigenaar zette `PLAY_SERVICE_ACCOUNT_JSON` (serviceaccount met alleen "Apps vrijgeven aan testtracks"). PR #155 gemerged
  17 okt op zijn verzoek; release `v0.19.70` gecontroleerd: APK, beide `.deb`'s en `.aab`; de Play-stap sloeg zichzelf
  correct over (app niet veranderd).

## Versie 0.19.71 (in- en uitloggen in de app, onleesbaar bestand)

- Gemeld door de eigenaar (17 okt), bij het maken van de Play-screenshots met het demo-account:
  1. Uitgelogd bij het hoofdaccount en tijdens het intypen van het demo-account terug in de app gezet. Oorzaak: na
     "Uitloggen" stuurden zowel `account.tsx` (`/cloud?choose=1`) als de tabbladen (`Redirect "/"` → `/cloud`) naar de
     serverlijst; de tweede lijst (zonder `choose`) opende met het nog aangemelde Vidalune-account de enige server en
     meldde opnieuw aan. Nu stuurt alleen de tabbladen-layout door (`signedOutRoute` in `app/src/lib/start.ts`): na
     uitloggen naar de lijst die niets vanzelf opent, na een door de server beëindigde sessie naar de start (opent de
     laatste server weer, zoals voorheen).
  2. Na weer inloggen nog de oude bibliotheek tot verversen. Oorzaak: de lijsten zijn per server bewaard (`serverUrl` in
     de querysleutel), niet per account; demo en hoofdaccount delen dezelfde server. Nu wist `signIn` de hele cache.
  3. Tabblad heette in het Engels "Categorieën"; nu "Genres".
- Big Buck Bunny speelde nergens: het bestand was 0 bytes (download mislukt, `moov atom not found`). De afspeelcontrole
  zei toch "Omzetten op de server staat uit" (vaste tekst bij elk niet-afspeelbaar bestand, ook met omzetten aan). Nu:
  onleesbaar bestand (leesfout en geen videocodec) → "kan niet gelezen worden: leeg of beschadigd, opnieuw downloaden";
  omzetten aan maar niet mogelijk → geen-encoder-melding; alleen echt uit → de oude tekst
  (`analyzePlayback(..., transcodingOn)`). Filmpagina op de website en in de app tonen bij zo'n bestand die melding in
  plaats van Afspelen. Afleveringen sinds 0.20.32 ook.
- Tests: backend (onleesbaar bestand, omzetten aan/uit; faalt op de oude code), frontend (filmpagina zonder Afspelen),
  app (`signedOutRoute`, `noReadableFile`). De schermen van de app zelf hebben geen testomgeving: op de telefoon testen
  (uitloggen, ander account intypen, terug naar het hoofdaccount). Backend 584, frontend 342, app 164 tests; typechecks
  en lint (4 bekende waarschuwingen) slagen.
- De app verandert, dus deze release gaat als eerste automatisch naar de interne test (test van 0.19.70).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1971) en beide lockfiles bijgewerkt.
- PR #156 gemerged 17 okt op verzoek van de eigenaar; release `v0.19.71` gecontroleerd: APK, beide `.deb`'s en `.aab`. Het
  `.aab` ging vanzelf naar de interne test en staat in de Play Console op Actief (versiecode 1971): automatisch uploaden werkt.

## Versie 0.19.72 (wachtwoord in de app)

- Gemeld door de eigenaar (17 okt): het wachtwoordveld begint met een hoofdletter. Leeropdracht: de eigenaar vond zelf
  `autoCapitalize="none"`; samen gekozen het op één plek te regelen. `Field` (`app/src/components/ui.tsx`) geeft elk veld
  met `secureTextEntry` standaard geen hoofdletter en geen autocorrectie (`textEntryDefaults`, `app/src/lib/textEntry.ts`);
  een veld kan het zelf nog anders zetten.
- Gemeld door de eigenaar (17 okt): een tester kon in de app zijn wachtwoord niet wijzigen ("verkeerd wachtwoord"). Oorzaak:
  het scherm Wachtwoord wijzigen veranderde het eigen wachtwoord van de mediaserver (`/api/account/password` op de server),
  terwijl de app sinds 0.19.55 alleen met het Vidalune-account inlogt; dat serverwachtwoord kent de kijker niet. Nu wijzigt
  het scherm het wachtwoord van het Vidalune-account (`POST /api/account/password` op vidalune.com, `cloud.changePassword`);
  andere apparaten worden daarbij afgemeld (het vinkje is weg, met uitleg). Een 401 met "Wrong password." betekent een fout
  huidig wachtwoord, niet uitgelogd (`wrongPassword`). Minstens 8 tekens, net als de accountservice.
- Tests: app (`textEntryDefaults`, `changePassword` naar vidalune.com met token, fout wachtwoord vs. uitgelogd). App 168
  tests, typechecks, lint (4 bekende waarschuwingen) slagen. Het scherm zelf op de telefoon testen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1972) en beide lockfiles bijgewerkt.
- PR #157 gemerged 17 okt op verzoek van de eigenaar ("Merge het maar"); release `v0.19.72` gecontroleerd: APK, beide `.deb`'s en
  `.aab`; de stap "Send to the Play Store (internal test)" slaagde (geen terugval op concept).
- Play Store (17 okt): de eigenaar wil zijn volledige naam niet bij "App support". De ontwikkelaarsnaam staat al op Vidalune;
  bij een persoonlijk account toont Google toch de eigen naam. Alleen een organisatieaccount (bedrijf, bv. eenmanszaak met
  KvK, plus D-U-N-S-nummer; app overzetten met "App overdragen") verandert dat. **Besluit vóór de openbare release.** Eigenaar (5 dec): geregeld.

## Versie 0.19.73 (1080p-afleveringen niet meer als 720p)

- Gemeld door de eigenaar (17 okt, screenshots van Sonarr/Prowlarr en de serie Jack Ryan): series worden in 1080p
  binnengehaald, maar de afleveringslijst op de website toont 720p. Oorzaak: de seizoenslijst van de server gaf per
  aflevering alleen de hoogte mee, en `ShowDetail.tsx` schatte de breedte als 16:9. Blu-ray-encodes zonder zwarte balken
  zijn vaak 1920×800; geschat 1422 breed, dus "720p". Nu geeft de server ook de breedte (`width` in
  `/api/shows/:id/seasons/:n`) en de lijst gebruikt die (terugval op de schatting voor een oudere server). De filmpagina
  gebruikte al de echte breedte. `cleanup.ts` gebruikt alleen de hoogte als er geen breedte bekend is, dus geen wijziging.
  De app toont geen resolutie per aflevering.
- Tests: backend (seizoenslijst geeft breedte en hoogte) en frontend (1920×800 toont 1080p, niet 720p); beide falen op de
  oude code. Backend 585 en frontend 343 tests, typechecks en lint (4 bekende waarschuwingen) slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1973) en beide lockfiles bijgewerkt.
- PR #158 gemerged 17 okt op verzoek van de eigenaar ("Merge het maar"); release `v0.19.73` gecontroleerd: APK, beide `.deb`'s en
  `.aab`; de app is niet veranderd, dus niets naar Play.
- Bevestigd door de eigenaar (17 okt) na het bijwerken: "Hij doet het nu staat er 1080P".

## Versie 0.19.74 (Vidalune voor Windows)

- Op verzoek van de eigenaar ("bouw het maar", 17 okt), na de keuzes onder Ideeën (achtergrond met icoon naast de klok;
  afsluiten, ook via Taakbeheer, stopt de server; Vidalune-account blijft gekoppeld na een herstart).
- Installer `vidalune-<versie>-setup.exe` (NSIS, `packaging/windows/installer.nsi`), op Linux gebouwd met
  `packaging/windows/build.sh`: server en website, Node 22 en de serverpakketten voor Windows (`better-sqlite3`,
  `@node-rs/argon2` win32-x64), FFmpeg 7.1.1 (essentials-build van gyan.dev, GPL, vaste checksum) en het icoonprogramma.
  Installeert in `C:\Program Files\Vidalune`, data in `C:\ProgramData\Vidalune` (blijft bij bijwerken en standaard bij
  verwijderen), start bij aanmelden (HKLM `Run`), snelkoppeling in Start, firewallregel voor `node.exe`, staat in Apps.
  Nog niet ondertekend: SmartScreen waarschuwt ("Meer informatie → Toch uitvoeren").
- Icoonprogramma `VidaluneTray.exe` (`packaging/windows/tray/VidaluneTray.cs`, C# voor .NET Framework 4.6.2, gecompileerd met
  Mono `mcs`): start de server in een Windows Job Object met `KILL_ON_JOB_CLOSE` (server en FFmpeg stoppen hoe het icoon
  ook eindigt), menu Openen/Herstarten/Logboek/Afsluiten (vraagt eerst als er iemand kijkt), grijs icoon tijdens starten
  of na stoppen, start de server opnieuw na een crash (na vijf keer in tien minuten niet meer), houdt de pc wakker
  zolang er gekeken wordt, opent bij de eerste start de website. `MEDIA_ROOTS` = alle gereedstaande stations (tenzij in
  `vidalune.env`), log in `C:\ProgramData\Vidalune\logs\vidalune.log`. Teksten Nederlands of Engels (Windows-taal).
- Server: `STATUS_FILE` (kijkers voor het icoon, elke 5 s) en `STOP_ON_STDIN_END` (netjes stoppen als het icoon de invoer
  sluit) in `backend/src/services/tray.ts`; HLS pauzeert FFmpeg niet op Windows (kan daar niet); de mapkiezer verbergt
  `$Recycle.Bin`, `System Volume Information` en `Recovery` op Windows.
- vidalune.com: `/download/windows` en een blok Windows op `/install` (Engels en Nederlands). De Windows-workflow
  (`windows.yml`) draait na de Android-app (en bij een PR die `packaging/windows/` of de workflow wijzigt); de accountservice-image daarna (in plaats van na de Android-app), zodat de
  site de installer van dezelfde release heeft.
- Nog niet: Intel Quick Sync en AMD voor video omzetten op Windows (NVENC en processor werken), ondertekening, een
  updatemelding in het icoon.
- Tests: backend (statusbestand, stoppen bij gesloten invoer, niets zonder icoon, Windows-systeemmappen), cloud
  (download en installpagina). In CI op `windows-latest` (`test-install.ps1`): installeren, starten, website en status,
  icoon via Taakbeheer beëindigen stopt de server, bijwerken over een draaiende Vidalune houdt de data, verwijderen.
  Lokaal: installer gebouwd (77 MB), backend 590, frontend 343, cloud 178, app 168 tests, typechecks en lint (4 bekende
  waarschuwingen) slagen. Door de eigenaar op een echte Windows-pc te testen (icoon, afsluiten, herstart van de pc).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1974) en beide lockfiles bijgewerkt.
- PR #159 gemerged 17 okt op verzoek van de eigenaar ("merge het maar"); release `v0.19.74` gecontroleerd: APK, beide `.deb`'s,
  `.aab` en `vidalune-0.19.74-setup.exe` (de Windows-test in CI slaagde op de release). De accountservice-image startte
  daarna niet vanzelf: GitHub voert via `workflow_run` hooguit drie workflows na elkaar uit (Docker → Debian → Android →
  Windows), de image was de vierde. Met de hand gestart (workflow_dispatch) zodat vidalune.com de installer krijgt;
  structureel opgelost in 0.19.75.

## Versie 0.19.75 (andere seizoenen van een serie aanvragen)

- Op verzoek van de eigenaar ("bouw het maar", 17 okt), na zijn melding: staat één seizoen van een serie op de server,
  dan is geen ander seizoen meer aan te vragen; de knop verdwijnt. Lokaal gebouwd terwijl de release van 0.19.74 nog
  liep; de PR pas na een complete release van 0.19.74.
- Server (`backend/src/routes/seerr.ts`): `seasonsHere` zoekt per serie (TMDB-id) de seizoenen met minstens één
  aflevering met een bestand, op de hele server. Op de aanvraagpagina krijgen die seizoenen de status "available"
  (als Seerr ze niet al anders kent); de andere blijven open. Een aanvraag voor een serie wordt niet meer geweigerd
  omdat de serie hier staat: alleen de seizoenen die hier staan of al aangevraagd zijn vallen af ("alles" = de rest).
  Alleen seizoenen die hier staan: "Dit staat al in de bibliotheek"; anders "Dit is al aangevraagd". Een film blijft
  zoals voorheen.
- Website (`RequestDetail.tsx`) en app (`canRequestTitle`): bij een serie beslissen alleen de open seizoenen, niet
  "in de bibliotheek". Op de seriepagina (website en app) een knop "Seizoenen aanvragen" naar de aanvraagpagina
  (alleen met Seerr aan en een bekende TMDB-id); daarvoor opende een gevonden serie die hier staat meteen de serie
  zonder manier om meer seizoenen aan te vragen.
- Tests: backend (seizoen 1 hier, seizoen 2 aan te vragen, "alles" vraagt alleen seizoen 2, juiste meldingen; faalt
  op de oude code), website (aanvraagpagina met seizoen 1 hier, knop op de seriepagina met en zonder Seerr), app
  (`canRequestTitle`). Backend 591, frontend 346, cloud 178, app 169 tests; typechecks, lint (4 bekende waarschuwingen)
  en de frontend-build slagen. Het seriescherm van de app op de telefoon testen.
- Releaseketen: `windows.yml` start na de installer (ook als die mislukt) zelf de accountservice-image
  (`gh workflow run cloud-image.yml`, job `site`, `actions: write`), omdat `workflow_run` niet meer dan drie workflows
  na elkaar start. `cloud-image.yml` heeft daarom geen `workflow_run` meer; de controle van de `.deb`'s, de verplichte
  apt-sleutel en het overslaan van de buildcache gelden nu voor `workflow_dispatch` (de releasebuild).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1975) en beide lockfiles bijgewerkt.
- PR #160 gemerged 17 okt op verzoek van de eigenaar ("merge het maar"); release `v0.19.75` gecontroleerd: APK, beide `.deb`'s,
  `.aab` en `vidalune-0.19.75-setup.exe`. De keten werkt: de Windows-workflow startte zelf de accountservice-image
  (workflow_dispatch door github-actions, geslaagd). Het `.aab` ging naar de interne test (app veranderd).
- Feedback eigenaar (17 okt, na 0.19.75): "beetje omslachtig" dat "Seizoenen aanvragen" naar een andere pagina gaat terwijl
  de informatie hetzelfde is. Wens: seizoenen aanvragen op de seriepagina zelf. Voorbeeld van "ontbrekende seizoenen in
  de seizoenenlijst" gemaakt; de eigenaar koos (screenshot van het aanvraagvenster): "Doe het op deze manier maar op dezelfde
  pagina". Gebouwd in 0.19.76.

## Versie 0.19.76 (seizoenen aanvragen op de seriepagina zelf)

- Op verzoek van de eigenaar (17 okt): "Seizoenen aanvragen" opende in 0.19.75 een andere pagina met dezelfde informatie;
  nu opent hetzelfde aanvraagvenster (seizoenen aanvinken, wat er staat of al aangevraagd is staat grijs) op de seriepagina
  zelf, op de website en in de app. Wat Seerr van de serie weet wordt pas bij het klikken opgehaald (`/api/seerr/tv/:id`),
  dus de seriepagina vraagt Seerr niets extra bij het openen.
- Website: het venster is een eigen onderdeel `RequestDialog` (`frontend/src/components/RequestDialog.tsx`, met
  `SeerrDetails` en `openState`), gebruikt door de aanvraagpagina en de seriepagina. App: `SeasonPicker`
  (`app/src/components/SeasonPicker.tsx`), gebruikt door het aanvraagscherm en het seriescherm. Server ongewijzigd.
- Tests: website (op de seriepagina het venster openen, seizoenen die er staan zijn uit, aanvragen, venster sluit; zonder
  Seerr geen knop); de bestaande tests van de aanvraagpagina slagen ongewijzigd. De schermen van de app hebben geen
  testomgeving; op de telefoon testen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1976) en beide lockfiles bijgewerkt.
- PR #161 gemerged 17 okt op verzoek van de eigenaar ("merge het maar"); release `v0.19.76` gecontroleerd: APK, beide `.deb`'s,
  `.aab` en `vidalune-0.19.76-setup.exe`. De accountservice-image startte vanzelf na de Windows-workflow en slaagde; het `.aab`
  ging naar de interne test (app veranderd). Bevestigd door de eigenaar (17 okt): "Het doet het zoals ik het wil".

## Versie 0.19.77 (ondertitels gelijk na verder kijken tijdens een transcode)

- Op verzoek van de eigenaar ("bouw het, ik ga slapen je mag mergen als alles goed is", 18 okt), na zijn melding (zie
  "Gemeld tijdens het testen").
- `hlsArgs` (`backend/src/playback/hls.ts`), alleen bij omgezette video: geen eigen keyframes van de encoder meer (`-g`
  100000, overschrijft de `-g 48` van `encodeArgs`), afgedwongen keyframes op de grens vanaf het stuk ná het eerste van
  de run (het eerste beeld is al een keyframe; anders ontstaat een stuk van één beeld als dat beeld net vóór de grens
  ligt) en een nieuw stuk bij elk keyframe (`-hls_time 0.01`, zoals bij kopiëren). Geldt ook voor HLS op de Chromecast.
  De live stream (`remux.ts`) en de optimizer zijn niet veranderd.
- Test (`backend/test/hls.test.ts`, echte FFmpeg, 23,976 fps met AAC 5.1 zoals het echte bestand): elk stuk begint op
  zijn plek in de lijst, vanaf het begin en na een run die halverwege start; faalt op de oude code (2,05 s verschoven).
  Backend 592, frontend 346, cloud 178, app 169 tests; typechecks en lint (4 bekende waarschuwingen) slagen.
- Niet hier te testen: de hardware-encoders (NVENC, VAAPI) met de lange GOP. Door de eigenaar te testen: een film of serie
  die omgezet wordt (HEVC) halverwege verder kijken en de ondertitels volgen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1977) en beide lockfiles bijgewerkt.
- PR #162 gemerged 18 okt met toestemming van de eigenaar (alle checks groen); release `v0.19.77` gecontroleerd: APK, beide
  `.deb`'s, `.aab` en `vidalune-0.19.77-setup.exe`; de accountservice-image startte vanzelf na de Windows-workflow en slaagde.

## Versie 0.19.78 (eigen tv-speler, geen zwart vlak achter de ondertitels)

- Op verzoek van de eigenaar ("bouw het maar, en bouw de speler ook maar direct dan hebben we 2 klappen in 1", 18 okt),
  na zijn melding (zie "Gemeld tijdens het testen", punten 1 en 3).
- Zwart vlak: website en app sturen "geen achtergrond" als `#00000001` in plaats van `#00000000`
  (`castTextTrackStyle` in `app/src/lib/cast.ts` en `frontend/src/lib/cast.ts`). De Android-castbibliotheek maakte van
  `#00000000` het getal 0 ("geen kleur opgegeven"), waarna de tv zijn eigen zwarte vlak hield.
- Eigen tv-speler (`cloud/web/cast/`): geen `<cast-media-player>` meer; Google's framework speelt in een eigen `<video>`
  (`setMediaElement`). Vidalune tekent zelf: onderaan een balk met poster, regel erboven (S01E06 · …), titel,
  voortgangsbalk en tijden (in het bestand, ook als de stream verderop begint), een pauzeteken in het midden, een
  laadcirkel bij wachten en het donkere startscherm met logo en de titel die start. De balk staat er bij pauze en
  wachten, en 5 s na starten, verder spelen of spoelen. De ondertitels krijgen de stijl van de zender als CSS op de
  eigen video (`video::cue`, bij LOAD en EDIT_TRACKS_INFO, `cueCss` in `overlay.js`); zonder achtergrond geen vlak,
  ook als de zender de achtergrond weglaat.
- Tests: cloud (pagina met eigen video en onderdelen, `overlay.js` geserveerd, tijden in het bestand, wanneer de balk
  staat, ondertitelstijl als CSS met en zonder achtergrond), app (geen kleur die Android als 0 doorgeeft; faalt op de
  oude code), website en app (achtergrond "geen" is `#00000001`). Backend 592, frontend 346, cloud 181, app 170 tests;
  typechecks en lint (4 bekende waarschuwingen) slagen. Voorbeeld van het tv-scherm (pauze en starten) naar de eigenaar.
- Niet hier te testen: Google's framework met een eigen video op een echte Chromecast (afspelen, HLS, ondertitels in de
  eigen stijl). Door de eigenaar te testen na het bijwerken van de accountservice: casten, pauze, spoelen, ondertitels
  zonder vlak, en ondertitels aan/uit en een andere stijl tijdens het casten.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1978) en beide lockfiles bijgewerkt.
- PR #163 gemerged 18 okt met toestemming van de eigenaar ("Zodra dit goed is, kan je het mergen").
  Release `v0.19.78` gecontroleerd: APK, beide `.deb`'s, `.aab` en `vidalune-0.19.78-setup.exe`; de accountservice-image
  startte vanzelf na de Windows-workflow en slaagde.

## Versie 0.19.79 (tv-speler met de afstandsbediening)

- Op verzoek van de eigenaar (18 okt): "daarna de zelfde player bouwen voor op de Chromecast", volgens de vier
  goedgekeurde voorbeelden (fase 1 en 2 uit "Gemeld tijdens het testen"). Lokaal gebouwd terwijl de release van 0.19.78
  nog liep; de PR pas na een complete release van 0.19.78.
- Tv (`cloud/web/cast/`): `remote.js` (logica zonder het framework, getest) en `receiver.js` (tekent). Zonder menu:
  OK = afspelen/pauze (of "Intro overslaan" als die er staat), links/rechts = 10 s spoelen (snel drukken telt op),
  omhoog/omlaag = knoppenrij (10 s terug, pauze, 10 s vooruit, Ondertitels, Audio bij meer sporen, Volgende aflevering
  bij een serie), de gekozen knop wit en groter; Terug sluit menu en rij, en laat de tv daarna zelf Terug doen.
  Afspelen/pauze- en spoeltoetsen van de afstandsbediening gaan via Google's framework (niet dubbel). Menu rechts met
  tabbladen Ondertitels (uit of een spoor), Audio (laadt dezelfde plek met het andere spoor) en Stijl (grootte, kleur,
  achtergrond; onthouden op de tv, een stijl die de app of website daarna stuurt gaat voor). Streepjes voor recap, intro
  en aftiteling op de balk; "… overslaan" rechtsonder (net als op de website); kaart "Volgende aflevering over 10 s"
  bij de aftiteling met "Nu afspelen" en "Aftiteling kijken"; aan het einde start de volgende vanzelf. Teksten in het
  Nederlands of Engels (taal van de tv).
- Server: `GET /api/cast/tv` (audiosporen, segmenten, volgende aflevering) en `POST /api/cast/tv/session` (`next` of
  `audioIndex`, Zod strikt): alleen met het cast-token van een cast-sessie, voor dat bestand en die gebruiker, en met
  bibliotheektoegang; de volgende aflevering krijgt een eigen cast-token. De tv laadt die titel zelf en bewaart er de
  voortgang van.
- Website en app volgen de tv: ze sturen `fileId` en `audioIndex` mee; start de tv zelf een andere titel, dan opent de
  speler die (website: zonder hem opnieuw op de tv te laden; app: met `?tv=1`, alleen de afstandsbediening) en bewaart
  de oude geen tv-positie meer. Een ondertitel die op de tv gekozen wordt, komt terug in website en app en wordt onthouden
  als keuze (punt 2 van de cast-melding); een keuze op de telefoon/browser gaat 5 s voor op wat de tv nog meldt. Tijdens
  casten telt alleen de tv af naar de volgende aflevering.
- Tests: backend (tv-info, nieuwe sessie voor de volgende aflevering en ander audiospoor, tokens en toegang), cloud
  (toetsen, knoppen, menu, overslaan, volgende aflevering, stijl, laadverzoek, taal; bestanden geserveerd), website
  (hook volgt de tv en zijn ondertitel; speler volgt zonder opnieuw laden, laadt wel een hier gekozen titel), app
  (`tvMedia`, `tvSubtitleKey`, `followTv`). Backend 595, frontend 349, cloud 192, app 173 tests; alle typechecks, lint (4
  bekende waarschuwingen) en de builds slagen. Ook met een nagebootst framework doorgeklikt (overslaan, rij, menu, stijl,
  volgende aflevering).
- Niet hier te testen: of de pijltjes van de afstandsbediening bij de pagina aankomen (Chromecast met Google TV), Google's
  framework met eigen video en tekstsporen. Door de eigenaar te testen na het bijwerken: alles met de afstandsbediening,
  een serie tot de aftiteling, en op de tv een ondertitel kiezen en daarna in de app kijken.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1979) en beide lockfiles bijgewerkt.
- PR #164 gemerged 18 okt met toestemming van de eigenaar ("Merge het als het groen is"; alle checks groen); release
  `v0.19.79` gecontroleerd: APK, beide `.deb`'s, `.aab` en `vidalune-0.19.79-setup.exe`; de accountservice-image startte
  vanzelf na de Windows-workflow en slaagde.

## Versie 0.19.80 (kopie van de optimizer naast de film, media standaard beschrijfbaar)

- Op verzoek van de eigenaar ("Bouw het", 18 okt), na zijn melding (zie "Gemeld tijdens het testen").
- De klare kopie staat naast het origineel als `<naam>.vidalune-720p.mp4` of `-1080p.mp4` (`copyBeside` in
  `backend/src/services/optimized-copy.ts`). Het werk (segmenten, checkpoints) blijft in `data/optimized/`, zodat hervatten
  na een update gewoon werkt; alleen het samenvoegen schrijft naast de film (als `….partial.mp4`, daarna hernoemd).
  Scanner en mapbewaker slaan die namen over (`isOptimizedCopy`), dus geen tweede bestand en niet bij "dubbele bestanden"
  in Opschonen. Is de map van de film alleen-lezen (`:ro`), dan blijft de kopie in de datamap (`location: 'data'`);
  Beheer > Optimalisatie zegt bij een klare kopie waar hij staat. Ruimte wordt gecontroleerd op beide plekken.
- Opruimen: de kopie gaat weg bij verwijderen in Beheer > Optimalisatie, bij verwijderen via Opschonen en als de film
  uit de bibliotheek verdwijnt (scan). Een half geschreven kopie van een afgebroken run wordt bij een nieuwe poging gewist.
- Bestaande kopieën uit de datamap gaan een minuut na het starten vanzelf naast hun film (`relocate`, één tegelijk,
  kopiëren en dan pas de oude weg); bij een alleen-lezen map blijven ze staan.
- `:ro` weg uit de voorbeelden: README (compose en extra schijven), `docker/DOCKERHUB.md`, `docker-compose.build.yml` en
  het compose-bestand van het installatiescript (`cloud/src/install.ts`), met uitleg dat `:ro` mag voor wie een map
  alleen-lezen wil (dan geen Opschonen en kopieën in de datamap). README: nieuw stukje "Compatible copies" en
  `optimized/` in de tabel van de datamap. De CI-rooktest houdt `:ro` (test juist die situatie).
- Tests: backend (naam en herkenning, niet gescand, naast de film na een echte encode en na herscannen nog één bestand,
  alleen-lezen map naar de datamap, verplaatsen van oude kopieën en niet bij alleen-lezen, verwijderen via Beheer en bij
  verdwijnen uit de bibliotheek, half geschreven kopie gewist; bestaande hervat- en stoptests op de nieuwe plek), cleanup
  (kopie gaat mee met verwijderen), cloud (installatiescript zonder `:ro`), frontend (waar de kopie staat). Backend 600,
  frontend 350, cloud 192, app 173 tests; typechecks, lint (4 bekende waarschuwingen) en builds slagen.
- Door de eigenaar te testen: na het bijwerken (media al zonder `:ro`) een nieuwe kopie maken en kijken of hij naast de
  film staat; een minuut na het starten verhuizen bestaande kopieën uit `data/optimized/`.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1980) en beide lockfiles bijgewerkt.
- PR #165 gemerged 18 okt op verzoek van de eigenaar ("merge het maar"; alle checks groen); release `v0.19.80`
  gecontroleerd: APK, beide `.deb`'s, `.aab` en `vidalune-0.19.80-setup.exe`; de accountservice-image startte vanzelf na
  de Windows-workflow en slaagde.

## Versie 0.19.81 (rustig omzetten, ondertitel laden, audiospoor onthouden, seizoenenknop)

- Besluit eigenaar (19 okt): "Ja goede optie" voor rustig omzetten op Windows, vooruit omzetten instelbaar, de
  seizoenenknop en "Ondertitel laden…"; 20 okt: "Neem de dubbele beschrijving maar mee in 0.19.81" en voor het
  audiospoor "Neem het mee in 0.19.81 en je hoeft niet te wachten op mijn idee".
- Rustig omzetten op Windows (`HlsOptions.canPause` in `hls.ts`): waar FFmpeg niet gepauzeerd kan worden, wordt hij
  gestopt als hij ver genoeg vooruit is (`restFrom`) en later vanaf het volgende stuk opnieuw gestart; een rustende
  conversie telt mee in de conversielimiet. Test met echte FFmpeg faalt op de oude code.
- Vooruit omzetten in seconden: `aheadSeconds` (standaard 120, Zod 30 tot 3600, alleen beheerder, auditlog), veld onder
  Beheer > Afspelen (`AheadSettings`); verder gaan blijft op de helft. README bijgewerkt.
- Speler (website): "Ondertitel laden…" na 0,6 s en "kon niet geladen worden" (`trackLoads`, `subStatus`).
- Seriepagina (website): seizoenstekst verborgen als hij gelijk is aan die van de serie (`sameText`).
- Audiospoor onthouden: de taal van het gekozen spoor wordt bewaard (website `setPrefs` `audioLanguage`, ook bij een
  keuze op de tv en in Account; app `rememberAudio` op het toestel, ook een keuze op de tv) en de volgende titel start
  in die taal als hij die heeft (`preferredAudio` in de app; anders de accounttaal, anders het standaardspoor). De tv
  geeft de taal mee bij de volgende aflevering (`audioLanguage` in `/api/cast/tv/session`, Zod).
- Seizoenenknop: `GET /api/seerr/tv/:id/open` zegt of er nog seizoenen aan te vragen zijn (wat Seerr weet 5 minuten
  bewaard en na aanvragen, annuleren of resetten vergeten; wat hier staat telkens opgezocht; Seerr plat: knop blijft).
  Website en app tonen de knop alleen dan.
- Tests: backend (rusten op Windows, instelling, tv geeft taal door, seizoenenknop; falen op de oude code), website
  (ondertitel laden, instelling, dubbele tekst, audiokeuze bewaard en toegepast, seizoenenknop weg), app
  (`preferredAudio`, onthouden taal, `tvMedia` met audiospoor). Backend 604, frontend 355, cloud 192, app 178 tests;
  typechecks, lint (4 bekende waarschuwingen) en builds slagen. De schermen van de app op de telefoon testen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1981) en beide lockfiles bijgewerkt.
- PR #166 gemerged 20 okt op verzoek van de eigenaar ("Merge het maar"; alle checks groen). Release `v0.19.81` nog
  controleren: APK, beide `.deb`'s, `.aab` en `vidalune-0.19.81-setup.exe` (eigenaar heeft weinig tegoed; volgende sessie).

## Versie 0.19.82 (Android-app bouwt weer)

- Release `v0.19.81`: de Android-build faalde (`checkReleaseAarMetadata`). `react-native-google-cast` haalt standaard de
  nieuwste `play-services-cast-framework` (`+`); die nam `androidx.mediarouter 1.9.0-beta01` mee, dat compileSdk 37 en
  AGP 9.1 vraagt (wij: 36 en 8.12). Daardoor ontbraken APK, `.aab`, de Windows-installer en de nieuwe accountservice-image
  van 0.19.81 (Docker en `.deb`'s wel).
- Op verzoek van de eigenaar ("bouw maar en merge het daarna direct", 20 okt): versie vastgezet op 22.1.0
  (`androidPlayServicesCastFrameworkVersion` in `app/app.json`), test dat er een vaste versie staat. De APK eerst met de
  hand gebouwd op de branch (workflow "Android app", zonder Play Store).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1982) en beide lockfiles bijgewerkt.
- De handmatige APK-build op de branch slaagde (14 min). PR #167 gemerged 20 okt; release `v0.19.82` gecontroleerd: APK,
  beide `.deb`'s, `.aab`, `setup.exe` en accountservice-image.

## Versie 0.19.83 (castfixes)

- Op verzoek van de eigenaar ("Doe de fix voor het casten hier ook maar bij", 21 okt), na zijn melding van 20 okt (zie
  "Gemeld tijdens het testen": twee spelers, poster kapot, keuzes vergeten bij hervatten).
- Poster op de tv: de directe HTTPS-poort gaf 404 voor plaatjes; nu beantwoordt hij met het cast-token alles wat
  `castPath` kent (`servesDirect`, `direct-https.ts`). Een poster die toch niet laadt, laat de tv weg.
- Keuzes vergeten: website (`tvChanged` in `Player.tsx`) en app (`tvChanged` in `app/src/lib/cast.ts`) nemen alleen een
  wissel op de tv na de eerste melding per bestand over als keuze; de eerste melding na het laden overschrijft de
  voorkeur niet meer. Een titel die tijdens het casten opent, krijgt meteen de ondertitel mee (`pickStartSubtitle`).
- Twee spelers: de tv start Google's framework met `uiConfig.touchScreenOptimizedApp` (`startOptions` in `screen.js`),
  zodat het geen eigen bediening over de Vidalune-speler tekent. Op de echte tv te bevestigen.
- Tests: backend 605, frontend 357, cloud 193, app 180; typechecks, lint (4 bekende waarschuwingen) en builds slagen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1983) en beide lockfiles bijgewerkt.
- Door de eigenaar te testen na het bijwerken: alleen de Vidalune-speler op de tv, poster zichtbaar, een serie
  hervatten met dezelfde ondertitel en audio, een titel openen tijdens het casten met ondertitel.
- PR #168 gemerged 21 okt op verzoek van de eigenaar ("merge het maar"; alle checks groen); release `v0.19.83`
  gecontroleerd: APK, beide `.deb`'s, `.aab`, `vidalune-0.19.83-setup.exe` en de accountservice-image.

## Versie 0.19.84 (Vidalune-app op Google TV)

- Op verzoek van de eigenaar (21 okt: "Ik wil eigenlijk verder met de chromecast app", keuze "Vidalune-app op Google TV",
  "Bouw het meteen"): stap 1 en 2 uit "Vidalune als app op de Chromecast met Google TV" (installeren en starten,
  afspelen met de afstandsbediening), plus een zichtbare focus zodat Home → titel → afspelen met de pijltjes gaat.
- Installeren en starten: config-plugin `app/plugins/withTv.js` (`LEANBACK_LAUNCHER`, `android.software.leanback` en
  touchscreen niet verplicht, `android:banner`), banner `app/assets/tv-banner.png` (320×180). Telefoon ongewijzigd.
- Toetsen: lokale Expo-module `app/modules/vidalune-tv` (`RemoteKeysView`, Kotlin): houdt in de speler de focus en geeft
  pijltjes, OK en mediatoetsen door; Terug via `BackHandler`. Logica `app/src/lib/tvRemote.ts` (`pressKey`, zelfde
  keuzes als `cloud/web/cast/remote.js`): OK = afspelen/pauze of overslaan, ←/→ = stap (snel drukken telt op),
  ↑/↓ = balk met knoppenrij (terug, pauze, vooruit, Ondertitels, Audio, Volgende aflevering), menu rechts met
  Ondertitels/Audio, kaart "Volgende aflevering", Terug sluit en verlaat daarna de speler. Scherm `TvPlayer.tsx`.
- Bladeren: `FocusPressable` (`ui.tsx`, rand in accentkleur bij focus) op kaarten, knoppen, links en tabbladen; op de tv
  staan de tabbladen links. Geen castknop op de tv; de oriëntatie wordt op de tv nooit vastgezet.
- **Inloggen met een code en QR-code** (eigenaar 21 okt: "Ja de optie met code is wel heel slim", "Nog in 0.19.84",
  "Code is alleen bedoelt voor de chromecast app", "Kan het ook met een QR-code?"). Alleen op de tv; de telefoon logt in
  zoals voorheen. Accountservice: `POST /api/tv/code` (code via `newLinkCode`, 10 minuten, eigen geheim voor de tv),
  `POST /api/tv/confirm` (ingelogd, limiet 10 per minuut per account en IP) en `POST /api/tv/poll` (wachten, of eenmalig
  een app-sessie; 410 als verlopen). In het geheugen, net als `handoffs`: na een herstart gewoon een nieuwe code. Pagina
  vidalune.com/tv (`account.js`, eerst inloggen, code staat al ingevuld via de QR-code `…/tv#CODE`). App:
  `TvCodeSignIn.tsx` (code, QR met `qrcode-generator` 2.0.4, elke 5 s navragen, verlopen → nieuwe code), met "Toch
  inloggen met e-mail en wachtwoord". Tests: cloud `tv-sign-in.test.ts` (6: eenmalige sessie, alleen na bevestigen, fout/
  gebruikt/verlopen, geschorst account, limiet, pagina), app `tvSignIn.test.ts` en `cloud.test.ts` (aanroepen, verlopen).
- Securitycheck (eigenaar 21 okt: "Maak de pr, maar check eerst de security van dit allemaal", daarna "Los het op"):
  gevonden "device code phishing": iedereen kan een code aanvragen en iemand de link/QR `vidalune.com/tv#CODE` sturen;
  één klik van een ingelogd slachtoffer gaf de aanvrager een app-sessie (servers, tickets). Opgelost: na de code eerst
  `POST /api/tv/lookup`, dan een waarschuwing en "Ja, dit is mijn tv"; komt de bevestiging van een ander netwerk dan
  waar de tv de code vroeg (ander IPv4-adres of andere IPv6-/64, `sameNetwork`), dan ook de controlecode van 4 cijfers die
  alleen op de tv staat (niet in de QR-code); 3 foute controlecodes en de code vervalt. Mail "Er is een tv ingelogd met je
  account" (`tvSignedIn`); verstuurt pas als mail is ingesteld (eigenaar 21 okt: nog geen goede mailservice gevonden).
  Restrisico: iemand achter hetzelfde publieke adres (zelfde wifi, of toevallig dezelfde CGNAT van een provider) heeft
  geen controlecode nodig; de waarschuwing blijft. Cloud 204 tests (waarvan 10 voor de tv-code en 1 mail).
- Niet in deze versie: grotere 10-foot-lay-out
  van de andere schermen, Play Store voor tv. README bijgewerkt.
- Tests: `tvRemote.test.ts` (toetscodes, knoppen, rij, menu, overslaan, volgende aflevering, Terug, streepjes) en
  `tvApp.test.ts` (manifest, geen dubbele regels, plugin in app.json, bannermaat). App 199 en cloud 204 tests, alle
  typechecks, lint (4 bekende waarschuwingen) en de versietests slagen; `expo prebuild` geeft het juiste manifest en koppelt de nieuwe module.
- Niet hier te testen: de Kotlin-code (geen Android SDK; daarom de APK op de branch laten bouwen) en alles op een echte
  Chromecast met Google TV. Door de eigenaar te testen (accountservice bijwerken voor de code): APK installeren, Vidalune op het startscherm, inloggen met de QR-code, met de
  pijltjes een titel openen, afspelen, spoelen, ondertitels en audio kiezen, een serie tot de aftiteling, Terug.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1984) en beide lockfiles bijgewerkt.
- PR #171 gemerged 21 okt op verzoek van de eigenaar ("Merge het maar"; alle checks groen, APK eerst op de branch gebouwd);
  release `v0.19.84` gecontroleerd: APK, beide `.deb`'s, `.aab`, `vidalune-0.19.84-setup.exe` en de accountservice-image.
  De automatische voettekst met een sessielink in de PR-teksten van #170 en #171 is achteraf weggehaald.

## Versie 0.19.85 (Cast Connect, ondertitel en hervatpunt bij casten)

- Op verzoek van de eigenaar ("Bouw het maar", 21 okt), na zijn melding (zie "Gemeld tijdens het testen": Google's
  speler blijft bij casten, ondertitel vergeten) en "Hij onthoudt ook nog steeds niet als ik al een stuk van een
  film/serie gekeken heb".
- **Cast Connect**: casten naar een Google TV/Android TV met de Vidalune-app opent de titel in de eigen tv-speler van
  de app (0.19.84) in plaats van de webpagina. Kotlin in `app/modules/vidalune-tv` (`CastConnect.kt`: ontvanger,
  MediaSession, laadverzoek naar JavaScript, status en commando's terug; `VidaluneTvPackage.kt` start het met de app en
  geeft de intents door; `VidaluneReceiverOptions`, `VidaluneCastOptions` met `androidReceiverCompatible` voor de
  telefoon), `play-services-cast-tv` 21.1.1. Manifest via `withTv` (ontvangeropties, LAUNCH/LOAD-intents, eigen
  castopties; de plugin staat vóór react-native-google-cast zodat die van ons gelden). JavaScript: `lib/castConnect.ts`
  (route uit de customData: server, titel, positie, ondertitel, audio; andere server eerst openen via `/cloud?server=`),
  `CastConnectListener` in de root, de speler meldt status en volgt pauze/spoelen/stop/ondertitel van de zender.
- Zenders: website `androidReceiverCompatible: true`; website en app sturen `serverId` (nieuw in `/api/cast/session`),
  de titel en de ondertitel mee in de customData.
- **Ondertitel bij de webspeler**: de tv zet de gevraagde ondertitel terug als Google's framework hem bij het laden
  kwijtraakt (`needsTracks`); website en app nemen "uit" van de tv niet meer over als keuze.
- **Hervatpunt**: begon de tv vóór het hervatpunt, dan sloeg niemand meer iets op (tv en zenders wachtten tot de tv
  daar was). Nu stuurt de tv zichzelf er tot drie keer heen (`startSeek`) en slaat na een minuut kijken elders op waar
  je bent (`SETTLE_AFTER_SEC`).
- **Wisselen van titel tijdens casten** (gemeld door de eigenaar 21 okt: "als ik switch van film/serie stopt hij met
  casten en krijg ik een error code 2100"): 2100 is Android's "verzoek mislukt"; de tv kon de nieuwe titel niet laden.
  Oorzaak: de omzetting (transcode) van de vorige titel hield nog tot 3 minuten een plek in de conversielimiet; met een
  limiet van 1 weigerde de server de nieuwe titel (503) en de app stopte het casten. Nu stopt de server, als iemand een
  nieuwe omzetting start, zijn eigen omzettingen van andere titels die 20 s niet meer gevraagd zijn
  (`releaseMovedOn` in `hls.ts`); die van andere kijkers blijven. Test met echte FFmpeg.
- Tests: backend (serverId, omzetting vrijgeven), cloud (ondertitel terugzetten, hervatpunt opnieuw, opslaan na een minuut), website (tv
  meldt "uit": voorkeur blijft; customData en `androidReceiverCompatible`), app (`castConnect.test.ts`, customData,
  manifest en volgorde van de plugins). Niet hier te testen: de Kotlin-code (APK op de branch laten bouwen) en alles
  op een echte Chromecast met Google TV.
- **Tv-app als de website** (eigenaar 22 okt, na de eerste test op zijn Chromecast met foto's: "ik wil dat menu boven aan
  komt te staan net als de website", "de ondertiteling valt onder de tijdlijn", "maak de player zoveel mogelijk hetzelfde
  als de website en app, maak de player wel wat kleiner"; en "als je terug gaat uit de film/serie kan je niet meer bewegen"):
  tabbladen als balk bovenaan met logo (`TvTopBar`; de linkerbalk bleef open staan met een leeg vak bovenaan); de
  tv-speler zoals de website (titel linksboven, onderaan tijdlijn met daaronder terug/pauze/vooruit en de tijd, rechts
  ondertitels/audio/volgende; verloop in plaats van een blok; kleiner); ondertitels boven de bediening en boven het
  verloop (`tvSubtitleBottom`, `TV_BAR_HEIGHT`); na het verlaten van de speler krijgt het scherm eronder weer de focus
  (`RemoteKeysView.onDetachedFromWindow`). Oorzaak van de vastgelopen afstandsbediening: de speler hield de focus vast en
  bij het sluiten had niets meer de focus. Ook gevonden: de accountservice was nog niet bijgewerkt (geen code op de tv).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1985) en beide lockfiles bijgewerkt.
- PR #172 gemerged 22 okt op verzoek van de eigenaar ("Merge het maar als het groen is"; alle checks groen, APK eerst op de
  branch gebouwd); release `v0.19.85` gecontroleerd: APK, beide `.deb`'s, `.aab`, `vidalune-0.19.85-setup.exe` en de
  accountservice-image.

## Versie 0.19.86 (tv: ondertitels op tijd, vloeiend verloop, focus na de speler)

- Gemeld door de eigenaar (22 okt, foto van 0.19.85 op de tv): "Ondertiteling heeft een beetje vertraging, de app voelt
  beetje traag aan", "de shadow boven en onder aan heel erg zichtbaar", "de besturing valt nog steeds weg na het bekijken
  van een film/serie".
- Ondertitels (app, telefoon en tv): de regel kwam van de tijdmeldingen van de speler (elke 0,5 s), dus tot een halve
  seconde te laat. Nu leest de speler de tijd zelf 8 keer per seconde; het scherm tekent alleen opnieuw als de regel wisselt.
- Verloop achter de bediening: 12 losse banden gaven zichtbare strepen; nu één vloeiend plaatje (`assets/fade.png`,
  uitgerekt, minder donker aan de rand).
- Focus na de speler: in 0.19.85 werd één keer na 300 ms de focus teruggezet. Nu probeert de app het 3 s lang elke 200 ms
  zolang niets zichtbaars de focus heeft, en pakt de speler de focus alleen terug zolang hij zelf in beeld is. Niet op een
  echte tv te testen; blijft het, dan precies navragen wanneer (Terug, einde van de aflevering, volgende aflevering).
- Traag: niet aangewezen; minder hertekenen door de ondertitels. Navragen waar het traag voelt (bladeren of de speler).
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1986) en beide lockfiles bijgewerkt.
- PR #173 gemerged 22 okt op verzoek van de eigenaar ("Merge het maar"; alle checks groen); release `v0.19.86`
  gecontroleerd: APK, beide `.deb`'s, `.aab`, `vidalune-0.19.86-setup.exe` en de accountservice-image. De eigenaar heeft
  hem op de Chromecast staan.

- **Wensen eigenaar na het tv-startscherm** (22 okt: "Als je naar beneden gaat dat alles gewoon gecentreerd is zodat het
  niet half in beeld staat, dat zijn voor mij de belangrijke dingen, en de besturing moet blijven werken als je uit de
  film/serie gaat maakt niet uit of de serie afgelopen is"; "de hero iets vergroten waardoor het nog makkelijker is om te
  zien waar je bent"):
  - De rij met de focus schuift naar het midden van het scherm (`rowScroll` in `lib/tvHome.ts`).
  - Na de speler (Terug, of na de laatste aflevering) krijgt de knop of poster die hem opende de focus terug via
    `hasTVPreferredFocus` (`lib/tvFocus.ts`, `useTvFocus` in `FocusPressable`, `TvHome` en `TvTopBar`), naast de
    bestaande terugval in `RemoteKeysView`. Op de tv te bevestigen.
  - "Hero vergroten" opgevat als: het gekozen item groter maken. De gekozen poster/kaart wordt 10 % groter met een
    dikkere rand in accentkleur, tabbladen in de bovenbalk 8 %. Navragen of hij het grote blok bovenaan bedoelde.
- **"Intro overslaan" leek niet te werken** (eigenaar 22 okt). Waarschijnlijke oorzaak: bij een omgepakte of omgezette
  stream begint het beeld op het keyframe vóór het einde van de intro; de laatste seconden van de intro speelden dan
  opnieuw en de knop kwam meteen terug (ook na automatisch overslaan). Nu blijft de knop weg tot het afspelen voorbij
  het punt is waar het overslaan heen ging (`justSkipped` in `lib/skip.ts`); zelf spoelen biedt hem weer aan. Op de tv te
  bevestigen; werkt het dan nog niet, precies navragen wat er gebeurt (niets, pauze, of de intro speelt verder).
- **Startscherm op de tv zoals de website** (eigenaar 22 okt, eerst drie foto's van een grote streamingdienst: "probeer dit
  zoveel mogelijk na te maken, maar dan volledig in vidalune style"; daarna: "Het moet niet op netflix lijken he", "ik ben
  bang als het teveel op netflix lijkt dat ik er problemen mee ga krijgen"). Eerste versie (571943f) leek te veel op die
  dienst (account links, tabbladen in het midden, genretegels, uitklappende kaarten); vervangen door de opbouw van de
  eigen website: bovenbalk met logo, onderdelen met iconen en zoeken/account rechts (`TvTopBar`); Home op de tv
  (`TvHome.tsx`, logica in `lib/tvHome.ts`) met de hero van de website (verder kijken of nieuwste titel, Afspelen en
  Details), Verder kijken als brede kaarten, en posters die bij focus een rand in accentkleur krijgen met de details
  erover (jaar • lengte/seizoenen, waardering, genres), zoals bij hover op de website. Telefoon ongewijzigd. Tests:
  `tvHome.test.ts`; app 213 tests, typechecks en lint slagen. Op de tv te testen.

## Versie 0.19.87 (tv: detailpagina zoals de website, één stap omlaag)

- **Naar beneden gaat in meerdere stappen** (eigenaar 22 okt, op de bijgewerkte app op de Chromecast). Oorzaak: bij elke
  stap omlaag schoof Android de lijst eerst zelf net ver genoeg om de gekozen poster in beeld te krijgen
  (`scrollsChildToFocus`, standaard aan), en daarna schoof Vidalune de rij naar het midden (`toActive`). Nu doet alleen
  Vidalune het: `scrollsChildToFocus={false}` op de lijst van `TvHome`. Op de tv te bevestigen.
- **Detailpagina van een film/serie op de tv voelt niet fijn** (eigenaar 22 okt, 6 foto's: 4 van een grote streamingdienst
  als voorbeeld, 2 van Vidalune; "je hebt een hele grote banner en hele grote foto van de film/serie"). Nu op de tv: de
  telefoonpagina (`app/src/app/movie/[id].tsx`, `show/[id].tsx`): smalle banner bovenaan met daaronder een grote poster,
  titel, knoppen, en een lange lijst afleveringen onder elkaar; de koppen staan in het Engels ("Continue with S01E02",
  "Request seasons", "Series 1"). Voorstel (nog bespreken, niet de indeling van die dienst overnemen): een eigen
  tv-detailpagina in de stijl van de website (`DetailHero`): de achtergrondfoto gedimd over het hele scherm, geen
  losse grote poster; links titel, feiten, beschrijving en knoppen (Afspelen/Verder, Trailer, Seizoenen aanvragen,
  Kijklijst, Favoriet); voor een serie seizoenkeuze en de afleveringen als rij met still, en de beschrijving van de
  gekozen aflevering eronder. Engelse teksten: de eigenaar heeft zelf alles in het Engels staan
  (persoonlijke voorkeur); geen fout, niets aan doen.
  Eigenaar (22 okt): "Dat idee lijkt mij heel nice", "Niet 1 op 1 nagemaakt"; daarna "Oke doe dit maar eerst" en
  "Wil de update ook niet al te groot maken". Gebouwd, klein gehouden: `TvDetail.tsx` (`TvDetail`, `TvSeasonTabs`,
  `TvEpisodeRow`), logica in `lib/tvDetail.ts` (`episodeFacts`, `startEpisode`); film- en seriepagina gebruiken het
  alleen op de tv (zonder kopbalk), de telefoon is ongewijzigd. Achtergrond gedimd over het hele scherm, links titel,
  feiten, beschrijving en de bestaande knoppen; bij een serie seizoenen als tabbladen en de afleveringen als één rij
  stills die begint bij de volgende aflevering, met de beschrijving van de gekozen aflevering eronder. Tests:
  `tvDetail.test.ts`; app 222 tests, typechecks en lint (4 bekende waarschuwingen) slagen. Op de tv te testen.
- Versie in alle `package.json`'s, `app/app.json` (versionCode 1987) en beide lockfiles bijgewerkt. De app verandert,
  dus de release bouwt de APK en het `.aab` (geen build op de branch).
- PR #174 gemerged 22 okt op verzoek van de eigenaar ("Merge het maar"; alle checks groen). Releasecontrole op verzoek
  van de eigenaar niet gevolgd.

