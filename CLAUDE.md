# Toolbox

Web-app (PWA) voor het werk van een AV-integrator: voorraad met QR-codes, taken, projecten per klant, afmetingen en een
scanner. Werkt offline; gegevens staan op het toestel (IndexedDB) en, na inloggen, online (Firebase).

## Techniek

- Geen build-stap en geen npm: gewone ES-modules, Preact + htm uit `lib/preact-htm.js`. Wat in de repo staat, is wat
  online komt (GitHub Pages vanaf `main`).
- Eén stylesheet: `css/app.css`. Alle kleuren zijn variabelen bovenaan; latere blokken (per versie) overschrijven oudere.
- Commentaar en alle teksten in de app zijn Nederlands (nl-BE), in gewone taal.

## Onderdelen

| Onderdeel in de app | Adres | Code | Naam in de code |
| --- | --- | --- | --- |
| Home (keuzescherm) | `#/start` | `js/screens/start.js` | |
| Inventaris | `#/` | `js/screens/home.js`, `item.js`, `edit.js`, `scan.js`, `restock.js`, `usage.js` | items |
| Taken | `#/taken`, `#/lijst/…` | `js/screens/projects.js`, `js/projects-ui.js`, `sketch.js` | **projects**, notes, sketches |
| Projecten (per klant) | `#/projecten`, `#/project/…` | `js/screens/clients.js`, `js/screens/racks.js` | **clients**, clientRows |
| Afmetingen | `#/afmetingen` | `js/screens/devices.js` | devices |
| Scanner | `#/scanner` | `js/screens/scanner.js` | scans |
| Instellingen | `#/instellingen` | `js/screens/settings.js` | prefs |

Let op: "Projecten" in de app heet `client` in de code; `project` in de code is een lijst van Taken.

- Gegevens en alle wijzigingen: `js/store.js` (`store`, `prefs`). Opslag: `js/storage.js`. Online: `js/cloud.js`.
- Vorm van een project en zijn regels (toestel, VLAN, patch panel, frequentie, login, rack): `js/clients.js` (`KINDS`).
- Racks: rekenwerk in `js/racks.js`, tekeningen (SVG) in `js/rack-art.js`, afbeelding/PDF in `js/rack-export.js`.
- Zijbalk op een breed scherm: `js/desktop.js`. Gedeelde bouwstenen (knoppen, vensters…): `js/ui.js`.

## Afspraken voor de interface

- **AV-termen in het Engels**, de rest in het Nederlands. Engels: de systemen (Control, Audio, AV over IP, Displays…),
  Patch panel, Blank panel, Cable management, PDU, Shelf, Front/Rear, Full depth, en de soorten tekeningen. Nederlands
  gebleven: Toestel, Patchpunt, Netwerk, Frequenties.
- **Niets dubbel**: een instelling of gegeven staat op één plaats (bv. het aantal poorten van een switch enkel bij het
  toestel). Eén knop per actie per scherm: toevoegen gebeurt met de knop onderaan, niet ook met een + bovenaan.
- **Rustig**: geen kleurverlopen of gloed, één accentkleur. Minder gebruikte keuzes achter "Meer opties".
- In een rack zijn alle frontplaten donker en heeft elk element een naam; de knop Labels verbergt alle namen.
  Front / Rear / Beide kiest welke kant je ziet: één kant toont het rack groot, Beide (enkel op een breed scherm)
  zet ze naast elkaar.
- Verwijderen is altijd terug te draaien: 30 dagen bewaard (`deletedAt`), met Ongedaan maken in de melding. Verwijs
  enkel naar een prullenmand die echt bestaat (Instellingen voor hele projecten, het Overzicht van een project voor
  losse regels).

## Gegevens wijzigen

- Bestaande gegevens moeten blijven werken. Een nieuwe vorm of naam zet je om in `normRow`/`normClient`/`normItems`,
  en altijd met dezelfde uitkomst voor dezelfde invoer (anders denkt de synchronisatie dat er iets veranderde).
- De Excel-export (`js/clients-export.js`) gebruikt dezelfde velden en termen: mee aanpassen.

## Nieuwe versie

1. Versie ophogen in `js/version.js` **en** de `CACHE`-naam in `sw.js` (zelfde nummer). Zonder dat krijgen toestellen
   de wijziging niet.
2. Een nieuw bestand moet ook in de lijst `FILES` in `sw.js`.
3. Commit en pull request heten `Toolbox x.y.z: korte omschrijving`; samenvoegen met squash naar `main`.

## Testen

Er zijn geen automatische tests. Controleer in de browser (Playwright en Chromium staan klaar in een cloud-sessie):

- Start een eenvoudige webserver op de map en open `#/projecten`.
- Zonder login toont de app enkel het inlogscherm. Zet daarom vooraf in `localStorage` de sleutel
  `voorraad-instellingen` op `{"cloudUser":"demo@example.com","routesV":1}` en blokkeer `lib/firebase/**`.
- Testgegevens maak je in de pagina met `import('/js/store.js')` en `store.addClient`, `store.addRow`, `store.save`…
- Bekijk gsm (±390 px), tablet (±1000 px) en pc (≥1180 px, met zijbalk en tabellen), licht en donker.
- De camera (Scanner, Scannen) en online opslaan zijn zo niet te testen: vermeld dat.
