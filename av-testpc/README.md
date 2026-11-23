# AV Testpc

Maakt van een Intel NUC (gebouwd en getest met de NUC6i7KYK) een testtoestel voor in de rack. Je bedient alles vanaf je gsm of pc via een dashboard dat de NUC zelf aanbiedt. Er is geen internet nodig.

| Onderdeel | Wat het doet |
|---|---|
| **Beeld** | Live voorbeeld van wat er op het scherm staat. 18 testpatronen in de echte resolutie, volle kleuren, eigen tekst, testvideo's (lipsync, beweging, 4K60) en eigen video's en afbeeldingen. Uitgang en resolutie kiezen. EDID uitlezen: merk, model, serienummer, afmetingen, HDMI-versie, HDR en audioformaten. |
| **Audio** | Sinus, sweep, roze en witte ruis, polariteit en fase. Kanaaltest voor 2.0, 5.1 en 7.1 met gesproken kanaalnamen, kanaalwandeling en links/rechts. Testmuziek. Uitgangen: HDMI, jack, optisch en USB-interface. |
| **Netwerk** | Overzicht testpc → switch (poort en VLAN via LLDP/CDP) → gateway. IP-instelling (DHCP, vast of link-local). Ping, netwerkscan met fabrikant, poorttest met AV-poorten, DHCP-servers zoeken, DNS, traceroute en een snelheidstest tussen gsm en testpc. |
| **Dante** | Toestellen vinden (mDNS), de PTP-klok volgen (leader en sync), IGMP-querier, AES67-streams (SAP) en een gezondheidscheck: gigabit, EEE, subnetten en dubbele namen. |
| **Beheer** | Media opladen of van een USB-stick spelen. Snelle tests, testrapport (PDF), logboek, wifi-hotspot, pincode, klok gelijkzetten, herstarten en uitschakelen. |

## Hoe het werkt

```
gsm / pc ──(wifi-hotspot "AV-TESTPC" of LAN)──► NUC: dashboard op poort 80
                                                 ├─ mpv via DRM  → HDMI / DisplayPort (geen bureaublad nodig)
                                                 ├─ mpv audio    → HDMI / jack / optisch / USB
                                                 └─ netwerk- en Dante-tools op de LAN-poort
```

- **backend/** bevat Python (FastAPI). Testpatronen en testsignalen worden ter plaatse berekend. Video's speelt mpv rechtstreeks op het scherm af.
- **web/** bevat het dashboard: een web-app die je op je gsm aan het startscherm kunt toevoegen. Alles staat lokaal, ook de lettertypes en iconen.
- **system/** bevat het installatiescript, de opstartdienst en de regel die USB-sticks automatisch aankoppelt.

Zonder opdracht toont het scherm van de NUC een infoscherm met de naam en de IP-adressen, plus twee QR-codes: één om met de hotspot te verbinden en één om het dashboard te openen.

## Installeren op de NUC

1. **BIOS** (F2 bij het opstarten):
   - *Power → After Power Failure*: **Power On**, zodat de NUC vanzelf start als de rack stroom krijgt.
   - Zet *Wake on LAN* aan als je de NUC op afstand wilt kunnen aanzetten.
   - Installeer de laatste BIOS. Die bevat ook de firmware van de HDMI 2.0-chip (LSPCON) voor 4K60.
2. **Debian 12 of 13** installeren met de netinst-USB:
   - Bij *Softwareselectie* enkel **SSH-server** en **standaard systeemhulpmiddelen** aanvinken, geen bureaublad.
3. Deze map naar de NUC kopiëren, bijvoorbeeld met `git clone` of een USB-stick, en dan uitvoeren:

   ```bash
   sudo ./system/install.sh
   ```

   Dit heeft één keer internet nodig. Daarna werkt alles offline. Opnieuw uitvoeren werkt de app bij; je instellingen en media blijven bewaard.
4. Open **http://avtest.local**. Of verbind met de wifi **AV-TESTPC** (wachtwoord `avtest1234`) en open **http://10.42.0.1**. Verander dat wachtwoord via Systeem.

Naam en hotspot kun je bij de installatie meteen kiezen:

```bash
sudo AVTEST_HOSTNAME=avtest-zaal1 AVTEST_SSID=TEST-ZAAL1 AVTEST_PSK=geheim123 ./system/install.sh
```

## Uitproberen op een gewone pc

Zonder NUC, met voorbeeldgegevens:

```bash
cd backend
pip install -r requirements.txt
AVTEST_MOCK=1 python -m avtest --port 8080
```

Open daarna http://localhost:8080. Ook een API-overzicht is er: http://localhost:8080/api/docs.

## Goed om te weten

- **Eén geluidsbron tegelijk.** Een testsignaal neemt het over van het geluid van een video, en omgekeerd.
- **Niveaus.** Een sinus van -20 dBFS heeft zijn piek op -20 dBFS. Ruis staat op RMS-niveau. Volume 100% betekent geen versterking, dus wat je instelt is wat eruit komt.
- **HDMI-audio van de NUC6i7KYK.** De Linux-driver toont meerdere HDMI-uitgangen. Het dashboard markeert de uitgang waarop een scherm is aangesloten.
- **Dante.** De testpc luistert enkel mee op het netwerk; hij is zelf geen Dante-toestel. Wil je audio óp het Dante-netwerk zetten, sluit dan een Dante AVIO USB-adapter aan. Die verschijnt als USB-audio-uitgang.
- **Beveiliging.** Stel via Systeem een pincode in als de testpc op het netwerk van een klant hangt.

## Volgende stappen

- Ingangsmeter voor de USB-interface: niveau en spectrum van wat terugkomt.
- RGB-bereik van HDMI (volledig of beperkt) instellen vanuit het dashboard.
- Alleen-lezen-systeem, zodat de stroom zomaar uittrekken nooit kwaad kan.
- Een kant-en-klare image om meerdere NUC's in één keer te installeren.
