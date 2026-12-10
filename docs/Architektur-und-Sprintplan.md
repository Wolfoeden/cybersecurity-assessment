# Cybersecurity Assessment auf Cardano

Arbeitsdokument · 10. Dezember 2026 · Architekturentscheidung und Umsetzungsplan

## 1. Was wir in 72 Stunden liefern

Ein synthetischer Auftrag läuft vom Kundeneinstieg bis zum freigegebenen PDF-Bericht. Der Kunde hinterlegt das Honorar in Test-ADA auf Cardano Preprod. Der Senior prüft Antworten und Nachweise, gibt einen konkreten Bericht frei und registriert dessen Fingerprint für diesen Auftrag. Der Kunde kann den Bericht herunterladen, die PDF lokal verifizieren und anschließend per Wallet die Auszahlung autorisieren. Ein eigener Testfall zeigt die Rückzahlung. Das ist der erste durchgängige Produktnachweis.

Der Demonstrator enthält ein versioniertes Prüfprofil mit zwei eigenständig beantwortbaren Fragen, zwei zugeordneten Referenzstellen aus synthetischem Material, einem Beispielnachweis und einem Bericht mit Prüfumfang, Feststellungen, Fundstellen, offenen Punkten und Empfehlungen. Der Bericht ist als Preassessment gekennzeichnet. Der Senior kann den gesamten Fall selbst bearbeiten. Junior-Zuweisung, Admin-Oberfläche, Maßnahmenportal, breiter Normkatalog und OCR gehören in die nächste Ausbaustufe. Serafin ist Teil des Zielbilds. Eine echte, quellengebundene Funktion für einen Bewertungsvorschlag kommt in die Demo, wenn der durchgängige Preprod-Pfad bereits steht. Das MVP funktioniert auch mit einer vollständig menschlichen Bewertung.

Das bestehende XPORTAL-Design ist die Referenz für Typografie, Farben, Icons und Gestaltung der Arbeitsoberfläche. Wir bauen die Screens als React-Komponenten. Die bisherigen Bildentwürfe illustrieren mögliche Übergaben. Die Markenassets und ihr zulässiger Einsatz im öffentlichen Repo werden separat geprüft. Vorbestehende Bestandteile mit Quelle und Lizenz im README aufführen. Das Freitext-Parsing des alten Prüfumfangs, die HTML-Patches und die parallel berechnete Zuständigkeit übernehmen wir fachlich durch strukturierte Themen, eigene Komponenten und eine serverseitige Aufgabenliste.

## 2. Fachlicher Ablauf und Rollen

| Abschnitt | Wer handelt als Nächstes? | Ergebnis |
|---|---|---|
| Auftrag | Kunde beschreibt das Anliegen. Die Anwendung schlägt anhand des versionierten Prüfprofils passende Fragen vor. Senior prüft den strukturierten Umfang und gibt die konkrete Fragenauswahl frei. | Kunde sieht den konkreten Umfang, die Ausschlüsse und die Zahlungsbedingungen. |
| Auftragsbestätigung | Kunde bestätigt den Umfang und hinterlegt Test-ADA per Wallet. | Der Fall verwendet die vom Senior veröffentlichte Fragebogenversion. Nach bestätigter Einzahlung öffnet die Fragenansicht. |
| Fragen | Kunde beantwortet die Fragen und reicht den Beispielnachweis ein. | Der Senior sieht die Einreichung. Der Kunde sieht im Fall, dass das Prüfteam dran ist. |
| Prüfung | Senior bewertet und referenziert Fundstellen. Serafin kann mit freigegebenen Quellen einen Vorschlag vorbereiten. Der Senior verantwortet Feststellungen und gibt eine feste Berichtsversion frei. | Der Kunde erhält den freigegebenen Stand. Die PDF liegt privat vor. Ein Cardano-Nachweis bindet ihren Fingerprint an den Auftrag. |
| Bericht und Zahlung | Kunde lädt die PDF herunter, kann die Datei verifizieren und nimmt die Lieferung ausdrücklich an. | Eine separate Wallet-Unterschrift löst die Auszahlung aus. Der Fall zeigt den bestätigten Zahlungsstand. |

Die API liefert pro Rolle den aktuellen Status, die nächste erlaubte Aktion, ihren Bezug und bei Wartezeiten die verantwortliche Rolle. Dieselbe Antwort steuert Fallliste und Fallansicht. Der Kunde sieht im Berichtsschritt den PDF-Download als Hauptaktion. Dateiverifizierung und Zahlungsfreigabe sind eigene Aktionen. Für den Hackathon sind Kunden- und Senior-Zugänge vorab eingerichtet. Die konkrete Login-Methode hängt vom Repo-Bestand ab. Ohne vorhandenen Einstieg sind zwei serverseitige Demo-Zugänge mit Session-Cookie die kleinste Variante. Wallet-Verbindung dient für Cardano-Aktionen.

## 3. Architektur mit zentraler Wissensbasis

Die **Wissensbasis steht fachlich in der Mitte**. Links arbeitet der Kunde in seinem Fall. Rechts legt der Assessor den Prüfumfang fest, bewertet Antworten und Nachweise und entscheidet über die Freigabe. Serafin unterstützt den Assessor mit Fundstellen aus der Wissensbasis und mit den für den konkreten Zweck freigegebenen Fallinformationen. Die Anwendung setzt Zugriffsrechte, Versionen und Freigaben serverseitig durch. Cardano bindet die freigegebene PDF an den Auftrag und wickelt das Escrow ab.

```mermaid
flowchart LR
    Kunde["Kunde"] <-->|"freigegebene Fragen und Befunde · Antworten und Nachweise"| Fall["Assessment · Fall und Freigaben"]
    Fall <-->|"versionierte Profile · Fragen · Quellen"| Wissen["Zentrale Wissensbasis"]
    Wissen -->|"relevante Fundstellen"| KI["Serafin"]
    Fall -->|"freigegebener Fallkontext"| KI
    KI -->|"Entwurf mit Fundstellen"| Assessor["Assessor / Senior"]
    Assessor <-->|"Prüfung · Bearbeitung · Veröffentlichung"| Fall
    Fall <-->|"Escrow-Status · Fingerprint-Nachweis"| Cardano["Cardano"]
```

### Fachliches Datenmodell und Erweiterung

| Bereich | Was er enthält | Wie wir ihn erweitern |
|---|---|---|
| Prüfprofile | Stabile Profil-ID und Version, Themen, Prüfkriterien, Auswahlregeln und Zuordnung zwischen Kriterien und Fragen. | Ein neues Paket kann z. B. ISO-27001 oder Lieferantenprüfung ergänzen. Der Prüfablauf bleibt für Profile mit denselben Übergaben wiederverwendbar. Ein Profil mit abweichenden Freigaben braucht eine ausdrücklich definierte Ablaufänderung. |
| Fragenkatalog | Stabile Frage-ID und Version, eindeutiger Fragetext, Antworttyp, gewünschte Nachweisart, zugehöriges Kriterium und Referenzen. | Fragen können ergänzt, präzisiert oder aus neuen Veröffentlichungen entfernt werden. Zwei Profile können dieselbe Frage referenzieren. Die Vorschau zeigt dem Assessor, warum eine Frage für den konkreten Umfang ausgewählt wurde. |
| Referenzquellen | Dokument-ID, Ausgabe, Art der Quelle, Nutzungsrechte, Geltungsbereich sowie referenzierbare Abschnitte mit Seite, Text und Herkunft. | Neue Quellen werden importiert, stichprobenartig auf lesbare Texte und korrekte Seiten geprüft und gezielt veröffentlicht. Fragen referenzieren konkrete Abschnitte. Interne bzw. mandantenspezifische Quellen brauchen eine eigene Zugriffsbeschränkung. Nur zur Weitergabe zugelassene Inhalte dürfen angezeigt oder an ein Modell gesendet werden. |
| Fall und Veröffentlichungen | Kundeneinreichungen, private Nachweise, Bewertungsentwürfe, veröffentlichte Fragebögen, freigegebene Feststellungen und Berichtsversionen. | Die Veröffentlichung hält die verwendeten Versionen und den Inhalt fest. Eine Änderung am Katalog lässt bereits versandte Fragen und Berichte intakt. Ein Wechsel im laufenden Fall braucht eine bewusste Neuveröffentlichung mit sichtbarer Änderung und Umgang mit vorhandenen Antworten. |

Der fachliche Zusammenhang lautet **Kriterium → Frage → Kundenantwort und Nachweis → Feststellung → Bericht**. Die Normstelle oder der Leitfaden begründet das Prüfkriterium. Der Kundennachweis trägt den konkreten Befund. Diese beiden Bezüge sind im Datenmodell und in der Prüferansicht getrennt nachvollziehbar. Falldaten bleiben im jeweiligen Fall. Eine Wiederverwendung als Wissensquelle setzt einen eigenen, dokumentierten Freigabeschritt voraus.

### Serafin und technischer Ausbau

1. Serafin bekommt den aktuellen Prüfauftrag, das ausgewählte Kriterium und die Quellen, die für diesen Fall und Zweck freigegeben wurden. Die Suche bevorzugt explizit zugeordnete Referenzen und kann danach passende zugängliche Stellen ergänzen. Der Assessor sieht Ausgabe, Abschnitt und Seite. Wenn eine Fundstelle fehlt, zeigt die Assistenz die Lücke an.
2. Der Modellvorschlag unterscheidet Prüfkriterium, konkrete Feststellung, Nachweis und offene Frage. Jede Tatsachenbehauptung zum Kunden braucht einen Fallbezug. Autorisierung und die Vorschau des tatsächlich zu sendenden Inhalts gelten auch beim Modellaufruf. Ändert sich der Inhalt vor dem Versand, muss die Vorschau neu bestätigt werden. Der Assessor prüft den Vorschlag. Die Veröffentlichung bleibt ein eigener Senior-Schritt. Serafin bekommt keine Berechtigungen für Veröffentlichung, Versand oder Zahlung.
3. Für den Hackathon werden Profil, Fragen und Quellen aus kleinen versionierten Dateien geladen. Die Zuordnungen und Versionen werden beim Laden geprüft. Zu Beginn reicht die direkte Zuordnung von Frage und Abschnitt. Mit wachsendem Bestand kommt die Volltextsuche hinzu. Semantische Suche wird anhand von Referenzfällen gegen die vorhandene Suche bewertet, bevor sie Teil der fachlichen Auswahl wird. Import, Indexierung und Modellaufrufe können bei wachsender Last separat ausgeführt werden. Fallführung und Freigaben bleiben im selben Anwendungskern.

### Technische Bausteine

| Baustein | Vorschlag für die Umsetzung | Zuständigkeit |
|---|---|---|
| Ein Monorepo | `cardano-init` mit Aiken, MeshJS und Yaci DevKit als Ausgangspunkt. Struktur und Versionen des erzeugten Projekts vor dem Einbau prüfen und im Lockfile festhalten. | Validator, Transaktionsbau, Demo-App und reproduzierbare Checks gemeinsam versionieren. |
| Weboberfläche | React, TypeScript, CSS-Variablen für XPORTAL-Gestaltung und `lucide-react` für Standard-Icons. Komponenten für Aufgabenstatus, Formulare und Dateiaktionen. | Kundeneinstieg, Prüfung, Download und lokale Fingerprint-Prüfung. |
| Anwendung | Ein Node.js-Prozess mit TypeScript. Vorhandenes Web-Framework prüfen. Bei leerem Scaffold React/Vite und ein schlanker Fastify-Server auf derselben Origin. SQLite für die Demo oder vorhandene Database-Anbindung verwenden, wenn sie reproduzierbar ist. | Sitzungen, Rollen, Fälle, Fragebogenversionen, Bewertung, Bericht und Cardano-Status. |
| Dateien | Feste PDF-Bytes und Nachweise in einem privaten lokalen Verzeichnis außerhalb des Webroots. Metadata im Fall. Zugriff per autorisierter Download-Route. | Bericht einmal erzeugen, freigeben, speichern und bei jedem Download dieselben Bytes liefern. |
| Cardano | Aiken-Validator und MeshJS für Transaktionen. Yaci für Devnet-Tests. Für Preprod zunächst einen der vorgesehenen Provider mit mitgebrachtem Schlüssel anbinden. | Verwahrung und Auszahlung der Test-ADA sowie belegbare Zuordnung des Fingerprints zum Auftrag. Wallets signieren. |
| Betrieb | Der dokumentierte Startbefehl startet die Demo lokal. IONOS kann optional eine öffentliche Demo über HTTPS bereitstellen. Anbieterzugang und Schlüssel bleiben am Server. | Für die Einreichung genügt lokal startbares Preprod. Für öffentliches Hosting auf IONOS eigener Prozess, getrennte Daten und Prüfung der verfügbaren Ressourcen. |

Die App führt fachliche Zustände. Cardano führt den bestätigten Geldzustand und den Fingerprint-Nachweis. Die App zeigt nach dem Absenden „Bestätigung ausstehend“ und übernimmt den neuen Zahlungszustand erst nach bestätigter Transaktion. Bei Provider-Ausfall bleibt der letzte bestätigte Stand sichtbar. Wiederholte Statusabfragen und erneutes Laden erzeugen keine zweite Zahlungsaktion.

### Daten und Vertrauensgrenzen

- **Privat im Fall:** Firmen- und Kontaktdaten, Prüfauftrag, Antworten, Nachweise, Feststellungen, Bericht, Rollen und die Zuordnung zwischen Fall und Cardano-Auftrag. Serverseitig Fallzugriff bei jeder Lese- und Schreiboperation prüfen. Junior kann später Bewertungen vorbereiten, Senior allein kann Prüfumfang und Abschlussbericht freigeben.
- **Öffentlich auf Cardano:** zufällige Auftragsreferenz, für den Vertrag nötige Wallet-Kennungen, Beträge, Fristen, Status und Fingerprint-Commitment. Wallet-Kennungen und Zahlungen können öffentlich zusammenhängend sichtbar sein. Unternehmensnamen, Berichtsinhalt und private Download-URLs bleiben im Fall. Preprod-Demo ausschließlich mit synthetischen Daten und eigenen Test-Wallets.
- **Fingerprint:** Vorschlag ist ein versioniertes SHA-256-Commitment über einen festen Kontext-Tag, die eindeutige Auftragsreferenz, einen privaten Zufallswert und die exakten PDF-Bytes. Binärformat und Testvektor festschreiben. Der Kunde erhält die PDF und die autorisierten Prüfdaten für diese Version. Der Browser berechnet den Wert lokal. Die Prüfansicht gleicht ihn mit dem bestätigten, vom erwarteten Validator erzeugten Nachweis der richtigen Version und Prüfer-Wallet ab. Die Prüfung bleibt nach Auszahlung möglich, indem sie die bestätigte Registrierung historisch auflöst. Ein Dateitreffer bestätigt die Byte-Übereinstimmung. Die Zuordnung der Wallet zur Person stammt aus dem Auftrag.
- **Berichtsversion:** Für den Hackathon genau eine freigegebene Lieferung pro Auftrag. Im Produkt können später neue Versionen mit eigenem Nachweis ergänzt werden. Der Stand in der Prüfansicht benennt die tatsächlich geprüfte Version.

### Vor dem Validator zu entscheiden

Vorschlag für die Demo: Nach der Finanzierung kann der Senior bis zur Lieferfrist genau einen Berichtsfingerprint registrieren. Die Registrierung führt denselben Auftrag mit unveränderten Vertragsparteien, Fristen und Honorar weiter. Der Kunde kann nach Lieferung und innerhalb der Annahmefrist mit seiner Wallet die Auszahlung an den vereinbarten Senior autorisieren. Ohne rechtzeitige Registrierung darf der Kunde nach Ablauf der Lieferfrist zurückfordern. Für die Frist nach erfolgter Lieferung ist eine Regel festzulegen. Ein Rückzahlungsrecht nach Ablauf macht die Demo abschließbar, gibt dem Kunden aber die Möglichkeit, nach Einsicht auf die Frist zu warten. Eine unabhängige Streitentscheidung kann das ausgleichen und erweitert den Validator. Diese Produktentscheidung muss als Annahme bzw. bestätigte Regel im README stehen. Keine Zahlung mit echten Mitteln auf Basis dieses Entwurfs.

Vor der Implementierung exakt festhalten, welche Signatur, Frist, Vertragsreferenz, Zustandsänderung und Auszahlung zu jedem Übergang gehören. Das auf Cardano gebundene Honorar muss vollständig am vereinbarten Ziel ankommen. Gebühren und nötige Mindestbeträge beim Transaktionsbau und in der Wallet-Vorschau ausdrücklich berücksichtigen. Vertragszustand lässt sich nicht durch eine nur ähnlich aussehende Transaktion ersetzen. Den konkreten ContractsLibrary-Baustein auswählen, mit Version und Verwendung dokumentieren und durch einen kleinen Test bestätigen. Der Katalog führt Escrow als untersuchten Kandidaten. Ein fertiger Escrow-Baustein ist daher keine eingeplante Abhängigkeit.

## 4. Umsetzungsplan und Abnahme

Alle Zeiten gelten für Deutschland. Interne Abgabe am 13. Dezember um 15:00 Uhr, offizielle Code-Abgabe um 19:00 Uhr. Reihenfolge ist wichtiger als die genaue Verteilung der Stunden.

| Zeitfenster | Arbeit | Abnahme vor dem Weitergehen |
|---|---|---|
| Do., 10.12., sofort bis 18:00 | Repo, Start-Commit, Sichtbarkeit und Teilnahme prüfen. Kickoff abwickeln. Toolchain im frischen Checkout prüfen. ContractsLibrary-Baustein auswählen. Zwei Test-Wallets und Provider vorbereiten. Zahlungsregeln festlegen. | Kickoff bestätigt. `just build` und `just test` laufen auf dem Ausgangsstand. Preprod-Provider antwortet, Wallets haben Test-ADA. |
| Do. bis Fr., 11.12., 13:00 | Aiken-Validator, Daten und Transaktionsbau für Finanzierung, Registrierung, Auszahlung und Rückzahlung implementieren. Einen Beispiel-Commitment-Wert verwenden. | Lokales Devnet zeigt Auszahlung und Rückzahlung. Falsche Wallet, falscher Empfänger, falsche Auftragsreferenz und Aktion außerhalb der Frist werden abgelehnt. |
| Fr., 11.12., bis 21:00 | Validator auf Preprod bereitstellen. Finanzieren, Fingerprint registrieren und auszahlen. Rückzahlung separat mit eigener Testfrist erproben, ohne den Demo-Lauf davon abhängig zu machen. | Bestätigte Transaktionsreferenzen pro Pfad dokumentiert. Bei Provider- oder Wallet-Problemen Ursachen beheben, bevor UI-Umfang wächst. |
| Sa., 12.12., bis 18:00 | Versioniertes Prüfprofil mit zwei Fragen und zugeordneten Quellen laden. Fall-API, Senior-Freigabe, unveränderliche PDF, Download, Rollen und Prüfoberfläche verbinden. Danach bestehende CI-Elemente anwenden. | Ein unabhängiger Testlauf kommt von der Anfrage bis zum Download und zur Wallet-Auszahlung. Originaldatei passt, eine geänderte Datei fällt durch, fremder Fallzugriff wird verweigert. |
| Sa. ab 18:00 bis So., 13.12., 12:00 | Fehler aus dem kompletten Testlauf korrigieren. README, `.env.example`, Testbelege, Script-Adressen und ggf. Policy-IDs dokumentieren. Frischer Checkout mit fremdem Provider-Key. | `just build`, `just test`, Devnet-E2E und der dokumentierte Startbefehl funktionieren. Demo mit zwei Wallets ist reproduzierbar. |
| So., 13.12., 12:00–15:00 | Abgabe-Commit festlegen, Intake- und Abgabeangaben vergleichen, finale Formulare prüfen und absenden. | Eingereichter SHA entspricht dem geprüften Checkout. Bestätigung festgehalten. Vier Stunden Puffer bis zur offiziellen Frist. |

Wenn Preprod am Freitag klemmt, streichen wir zusätzliche UI-Varianten und das optionale Hosting. Bei Engpässen am Samstag schrumpft der Katalog auf die zwei Fragen und der Bericht auf eine klare Vorlage. Der echte Cardano-Pfad, die rollensichere PDF-Freigabe und die reproduzierbaren Tests bleiben Pflicht.

**Abnahme für die Wissensarchitektur:** Eine weitere Frage oder Referenz wird als Datenänderung ergänzt. Ein neuer Fall kann sie mit der neuen Profilversion verwenden. Ein bereits veröffentlichter Fall behält seinen bisherigen Stand. Der Kunde sieht weder interne Quellen noch Bewertungsentwürfe und bekommt erst nach Veröffentlichung den neuen Fragen- oder Befundstand. Wenn Serafin Teil der Demo ist, zusätzlich je einen Vorschlag mit passender Fundstelle und mit fehlendem Nachweis prüfen.

**Einreichung:** Laut Regeln muss das Projekt im Wettbewerbszeitraum neu begonnen haben. Das Repo muss nach dem Start um 13:00 Uhr deutscher Zeit am 10. Dezember erstellt und von Beginn an öffentlich geführt werden. Der erste Commit stammt aus `cardano-init`. Alle Teammitglieder registrieren sich einzeln. Das Kickoff-Formular schließt am 11. Dezember um 00:59 Uhr. Die Abgabe enthält Repo-URL und finalen Commit-SHA. Das README enthält Team, Projektübersicht, verwendete Vorarbeiten, Tooling, Start- und Testanleitung, Script-Adressen und Policy-IDs, soweit eingesetzt. Ein öffentliches Frontend ist optional. Der Pitch erklärt Auftraggeber, Nutzen und mögliche Einnahmequelle. Für Teams ohne Präsentation ist der Pitch spätestens am 15. Dezember um 19:00 Uhr als PDF im Repo einzureichen. [Offizielle Regeln](https://alwaystrue.io/terms-hackathon)

**Repo-Stand am 10. Dezember:** Der erste Commit auf `main` enthält das unveränderte Gerüst von `cardano-init` v0.6.1 mit `--contracts-library --devnet yaci` (Aiken, MeshJS und Yaci). Das Beispiel nutzt das Settings-Protokoll. Die Anwendung für echte Prüfaufträge und der Preprod-Einsatz sind geplant.

**Offen** sind die Bestätigung der öffentlichen Sichtbarkeit seit Erstellung, der Kickoff-Status, die Regel für Rückzahlung nach erfolgter Lieferung und die Auswahl des konkreten ContractsLibrary-Bausteins.

## 5. Codex-Einstellung für den gesamten Sprint

Roman hat **GPT-6.2 Astra · High** für Planung, Implementierung, Tests und Review gewählt. Für die Abnahme zählen die ausgeführten Tests, der belegte Preprod-Lauf und die fachlich bestätigten Zahlungsregeln.

## Quellen zum Tooling

- [cardano-init und unterstützte Kombinationen](https://github.com/input-output-hk/cardano-init#usage)
- [ContractsLibrary-Katalog und Status](https://github.com/input-output-hk/contracts-library#contract-catalog)
- [Lucide für React](https://lucide.dev/guide/react)
