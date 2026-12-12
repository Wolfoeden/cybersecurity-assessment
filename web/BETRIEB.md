# Kundenportal lokal ausführen

Node.js 22, npm und das aus main gebaute Assessment-Blueprint werden für den vollständigen Lauf benötigt. Im Repo baut `just build` den Validator, dessen TypeScript-Bindings und das Portal. Anschließend im Ordner `web`:

```sh
npm run seed
npm start
```

Das Portal hört standardmäßig auf http://127.0.0.1:4317. Der Seed legt einen synthetischen Auftrag mit zwei fachlichen Fragen, einem Kunden und einem unabhängigen Senior an. Die zufälligen Zugangsdaten stehen in der ausgegebenen lokalen Datei.

Für lokale Entwicklung verwendet der Server PGlite mit persistentem PostgreSQL-Datenverzeichnis unter `PORTAL_DATA` (Standard `web/data`). Nur einen Server je eingebettetem Verzeichnis betreiben. Bei `DATABASE_URL` verwendet dieselbe SQL-Schicht reguläres PostgreSQL. Im Produktionsmodus sind PostgreSQL und HTTPS für das Sitzungscookie erforderlich. Die privaten Beispielnachweise und unveränderlichen PDF-Bytes liegen mit ihrer Metadatenversion in PostgreSQL. Der HTTP-Dateiserver liefert ausschließlich den gebauten Client aus.

Der Kunde kann pro Frage eine TXT-Datei bis 8 KB anfügen. Nach der Einreichung dokumentiert der zugeordnete Senior Feststellung und Empfehlung zu jeder Frage. Die Freigabe erzeugt genau eine PDF-Version. Die Downloadroute prüft die Sitzung und Fallzuordnung. Im Bericht berechnet Web Crypto den SHA-256 der gewählten Datei lokal und vergleicht ihn mit der freigegebenen Version.

## Anmeldung und Einladung

Die Startseite bietet Google, LinkedIn, GitHub und den E-Mail-Link über den vorhandenen XPORTAL-Anmeldedienst. Der Dienst benötigt `PORTAL_AUTH_URL`, `PORTAL_AUTH_PUBLIC_KEY` (öffentlicher Schlüssel) und `PORTAL_ORIGIN`. Für DEV wird der bereits in den Mailvorlagen berücksichtigte Rückweg `https://dev.x-portal.eu/auth/callback?lang=de&workspace=nis2` verwendet. OAuth- und E-Mail-Rückwege müssen ohne Query-Strings im Zugriffsprotokoll bleiben. Einen angeforderten E-Mail-Link im selben Browser öffnen.

Der Senior erstellt unter „Kunden einladen“ einen Auftrag und gibt den angezeigten Link an die eingetragene Adresse weiter. Der Login bestätigt die Adresse, der Server prüft die Fallzuordnung. Eine erste Pionieranmeldung berechtigt zur Pflege des eigenen Profils. Prüfrechte erfordern eine separate Freigabe. Bereits provisionierte Passwortkonten können über `/?zugang=bestand&wechsel=1` einsteigen.

Für den Betrieb mit bestehenden Fällen setzt der Dienst zusätzlich `PORTAL_CASE_BACKEND` auf die interne URL der XPORTAL-Fall-API und `PORTAL_CASE_SESSION_KEY` auf einen eigenen zufälligen 256-Bit-Schlüssel in Hex. Das neue Portal ruft die Fall-API im Kontext des bestätigten XPORTAL-Kontos auf. Fallnummern, Versionen, Rechte, Nachweise und Prüfspur bleiben in der ISMS-Datenbank. PostgreSQL im Portal hält die Anmeldung mit verschlüsselter Sitzung für den Fall-API-Aufruf. Das Prüfteam öffnet die bestehende Oberfläche über „Prüfarbeitsplatz öffnen“. Kunden bleiben bei ihren Aufgaben und den veröffentlichten Fragen im Portal. Die Nginx-Konfiguration unter `deploy/dev-portal.nginx` führt die Rückwege der Projektbörse zum XPORTAL-Backend. Das Portal kann die dort ausgestellte Sitzung auf derselben Domain nach Prüfung durch den Anmeldedienst übernehmen.

## Direktstart für neue 3PA-Aufträge auf DEV

1. ISMS- und Portal-Datenbank sichern und die Wiederherstellung separat prüfen. In der ISMS-Datenbank nach 0029 die Migration `deploy/ionos/isms/migrations/0030_direct_questionnaire.sql` aus XPORTAL einspielen. Sie ergänzt die Kennzeichnung für Direktaufträge und erlaubt die Übernahme eines noch nicht zugeteilten Falls während der Erhebung.
2. In Fall-API und Portal denselben neuen `PORTAL_3PA_SIGNING_KEY` als Servergeheimnis hinterlegen. Er muss aus 32 zufälligen Bytes in Hex-Schreibweise bestehen und vom Sitzungsschlüssel unabhängig sein. Beide Serveruhren synchron halten. Die Fall-API prüft Auftrag, Preis, Mandant und Konto anhand der Signatur mit einem Zeitfenster von 60 Sekunden. Keine Schlüssel in Browser, Build oder Repository übernehmen.
3. Zuerst die Fall-API einschließlich des versionierten Katalogs, dann das Portal mit aktualisiertem `server/schema.sql` veröffentlichen. Bestehende Fälle behalten ihren Fragenstand. Bei einem Rückbau die Annahme neuer Aufträge anhalten und bereits erstellte Direktaufträge mit einer kompatiblen Version weiterführen.
4. Vor der ersten Beauftragung Honorar und Zahlungsmodus kontrollieren. Bei einer geänderten Preisfassung muss das Unternehmen den aktuellen Preis erneut bestätigen. Die Einstellung zur Testrechnung ersetzt keinen realen Zahlungseingang.
5. Den Einstieg mit einem Unternehmenszugang auf Deutsch und Englisch prüfen. Ein Einzelunternehmen darf auch Angestellte haben. Die tatsächliche Teamgröße, die erbrachte Leistung und der Schutzbedarf steuern die Auswahl. Nach Bestätigung muss der Fragebogen sofort nutzbar sein, auch ohne zugeteilten Senior.
6. Im getrennten Senior-Konto Übernahme, Auswahlgründe, Antworten und Nachweise prüfen. Der Entwurf geht zum Faktencheck an das Unternehmen. Eine Bestätigung ohne Anmerkungen führt direkt zur Entscheidung des Seniors. Mit Korrekturen bleibt die Überarbeitung erforderlich. Freigabe, Wallet-Signatur und Zustellung separat prüfen. Der Bericht ist vor Zahlung einsehbar. Nur der PDF-Download erfordert zusätzlich die bestätigte Zahlung.

### Abnahme von 3PA Version 2

Bei neuen Aufträgen müssen Unternehmen jeder Größe Angaben zu Verarbeitungsorten, Unterauftragnehmern, KI, Cloud, Datensicherung und Betriebsumgebung machen (P0.6, P0.7, P0.8, P0.11, P0.12 und SD.3.2). Bei ungeklärten Angaben bleiben die betroffenen Fragen zur Prüfung offen. SD.3.2 wird schon im Einstieg beantwortet. Einen laufenden Fall mit seinem gespeicherten Fragenstand weiterführen.

Im Senior-Konto unter „Nachweise“ die Zuordnung zur Einzelfrage prüfen. Im Reiter „Bericht“ die Befunde, Maßnahmen, Fristen und offenen Punkte mit den Einzelbewertungen vergleichen. Der erste Klick auf „Bericht freigeben“ öffnet den Dialog. Abbrechen muss ohne Signatur und Versand möglich sein.

Für die gemeinsame Prüfspur zuerst die Fall-API mit dem Berechtigungskontext `access` veröffentlichen. Das Portal legt beim Start über `server/schema.sql` die zusätzliche Tabelle `portal_report_access` an. Die erforderlichen Datenbankrechte vor dem Start prüfen. Danach Download anfordern und im Verlauf die Ereignisse `portal.pdf.requested` und `portal.pdf.sent` kontrollieren. Das zweite Ereignis dokumentiert das Ende der Antwort auf dem Server. Ob der Empfänger die Datei gespeichert hat, ist daraus nicht ersichtlich. Vor Einführung der Protokollierung erfolgte Downloads lassen sich daraus nicht rekonstruieren.

## Ablauf bei bestehenden Fällen (Stand 11.12.2026)

1. Der Kunde stellt eine Anfrage.
2. Der Senior öffnet sie im Portal, legt den Prüfumfang fest und sendet das Angebot. Das Portal bestätigt dabei den Auftrag, speichert den Umfang und versendet ihn mit Kundenvorschau über die Fall-API. Mit dem Versand gibt der Senior die Standardfragen zum Umfang frei (`publish_questions`).
3. Nimmt der Kunde das Angebot an, veröffentlicht die Fall-API die Fragen sofort. Dafür braucht die Fall-API den Stand aus dem XPORTAL-Branch `claude/practical-einstein-vf261e`. Ohne ihn erscheint beim Senior nach der Annahme der Knopf „Fragen freigeben“.
4. Bewertung und Berichtsentwurf laufen im Prüfarbeitsplatz.
5. Bei der Freigabe erzeugt das Portal die PDF und speichert sie. Der Senior signiert ihren SHA-256-Fingerprint mit seiner Wallet als CIP-20-Nachricht auf Preprod. Danach übermittelt das Portal den Bericht.
6. Der Kunde überweist das Honorar mit einer einfachen Transaktion an das XPORTAL-Konto und lädt danach die PDF herunter. Es gibt keinen Escrow.

| Variable | Bedeutung | Standard |
|---|---|---|
| `PORTAL_FEE_ADDRESS` | Preprod-Adresse, die das Honorar empfängt | die am 11.12.2026 benannte Adresse im Code |
| `PORTAL_FEE_ADA` | Honorar in tADA | 1000 |

Die Wallet-Überweisung unterstützt Cardano Preprod. Ein Wechsel der Adresse allein aktiviert keinen Mainnet-Zahlungsweg.

## Alternative Zahlung auf Rechnung

Der Rechnungsweg gilt für die Prüfberichte der Fall-API. Das Datenbankschema wird in `server/schema.sql` angelegt. Vor dem ersten Start das vorhandene Portal-PostgreSQL sichern und die neuen Tabellen und die Sequenz in einer Testdatenbank prüfen. Die Rechnungs-PDF enthält personenbezogene Angaben. Zugriff und Aufbewahrung von Datenbank und Sicherungen entsprechend beschränken.

| Servervariable | Zweck |
| --- | --- |
| `PORTAL_INVOICE_MODE` | Fehlend oder `off` belässt den Preprod-Ablauf. `test` bietet Testrechnung und Preprod an. `live` erlaubt für neue Zahlungen ausschließlich EUR-Rechnungen. |
| `PORTAL_INVOICE_NET_CENTS`, `PORTAL_INVOICE_VAT_BPS`, `PORTAL_INVOICE_DAYS` | Nettopreis in Cent, Steuersatz in Basispunkten, Zahlungsziel in Tagen. Auch im Test erforderlich. |
| `PORTAL_INVOICE_TAX_NOTE` | Steuerlicher Hinweis, bei Steuersatz null erforderlich. |
| `PORTAL_INVOICE_SELLER`, `PORTAL_INVOICE_ADDRESS`, `PORTAL_INVOICE_TAX_ID` | Vollständiger Name des Ausstellers, bis zu vier Adresszeilen (Trenner `\n`) und Steuerkennung. |
| `PORTAL_INVOICE_BANK`, `PORTAL_INVOICE_IBAN`, `PORTAL_INVOICE_EMAIL` | Bankname, validierte Empfänger-IBAN und Kontakt des Ausstellers. Nur in der geschützten Serverkonfiguration setzen. |

Im Test ersetzt der Server die Ausstellerdaten einschließlich IBAN durch Testwerte. Es fließt kein Geld. Preise und Steuerangaben vor der ersten echten Rechnung fachlich freigeben. Die Ausgabe ist eine PDF, kein strukturierter Rechnungsdatensatz. Separate Datenbanken für Test und Echtbetrieb verwenden. Während aktiver Aufträge Preis und Modus nicht ändern. Testbuchungen schalten im Echtbetrieb keinen Bericht frei.

1. Nach Freigabe und Übermittlung des Berichts wählt das Unternehmen im Auftrag die Rechnung, prüft Empfänger, Anschrift und Gesamtbetrag und stimmt der PDF zu. Die ausgestellte Rechnung bleibt dem Auftrag fest zugeordnet. Ein späterer Wechsel zur Wallet ist ausgeschlossen.
2. Unter **Prüfwerkzeug → Administration → Rechnungen und Zahlungseingänge** die Rechnungsnummer suchen. Den vollständigen Zahlungseingang auf dem Konto prüfen. Erfassten Betrag, Buchungsdatum und eindeutige Bankreferenz abgleichen und bestätigen. Der Server speichert einen Hash der Referenz. Eine erneute Buchung derselben Referenz sowie die Bestätigung eigener Rechnungen werden abgewiesen.
3. Das Unternehmen kann den Status aktualisieren und die zugehörige Berichtsversion herunterladen. Die Nummer selbst gibt keinen Zugriff. Teilzahlungen, Storno und Neuausstellung werden nicht automatisch verarbeitet.


## Öffentlicher Nachweis auf Cardano Preprod

Für einen walletgebundenen Testfall vor dem Seed die beiden vereinbarten Zahlungsschlüssel-Hashes in `PREPROD_CUSTOMER_KEY` und `PREPROD_ASSESSOR_KEY` setzen. Der Seed gibt eine zufällige Auftragsreferenz aus. Den bestehenden Assessment-Escrow mit dieser Referenz und 5 tADA finanzieren und die freigegebene PDF über den Prüfer registrieren. Die Wallet-Transaktionen für Finanzierung und Lieferung werden außerhalb des Webservers mit den Bindings in `off-chain` signiert. Der Prüfer registriert ihre IDs mit authentifiziertem `POST /api/cases/:id/chain` und JSON `{revision,stage,hash}` (Stufen `funding` und `delivery`). Der Backend-Abgleich prüft Skriptadresse, Auftragsreferenz, Geldbetrag, verkettete Ausgaben, erwartete Schlüssel, Transaktionsgültigkeit und Dokumenthash. Der öffentliche Beleg ist eine Assessment-Escrow-Lieferung auf Preprod.

Nach positiver Dateiprüfung nimmt der Kunde die Lieferung ausdrücklich an und signiert die Auszahlung über seine CIP-30-Wallet. Die Anwendung zeigt den bestätigten Empfängerstatus und Explorerlink erst nach Abgleich mit der Chain. Eine erneute Übermittlung derselben signierten Transaktion ist idempotent.

## Abnahme

`npm test` prüft Rollen und Mandanten, konkurrierende Änderungen, Einreichung und einmalige Berichtsfreigabe. `npm run test:e2e` öffnet isolierte Chromium-Profile mit einer temporären Falldatenbank. Voraussetzung ist ein Playwright-Chromium (`npx playwright-core install chromium`) oder `BROWSER_PATH` mit einem installierten Chrome/Edge. Der E2E-Test beinhaltet Wiederaufnahme, Senior-Freigabe, echten Dateidownload, lokalen Hashvergleich und einen Negativtest. Mit `TEST_DATABASE_URL` laufen die Tests gegen eine separate PostgreSQL-Testdatenbank.

Der synthetische öffentliche Abnahmelauf verwendete den PDF-Fingerprint `1d222739da51d6445edd19d8a6512aa33193c107a8e56b4f486b59b5f444c870`. [Einzahlung](https://preprod.cexplorer.io/tx/e8282889b7880363e50d6021332908f2f6877f33255b3154224f68a2c623469e) · [Lieferung](https://preprod.cexplorer.io/tx/0e857311c431b6899ad0c3331eaea1ab1c395e002f543ef3abbcff0bd77ea55a) · [Auszahlung](https://preprod.cexplorer.io/tx/de5a10dcdc49b4e051db4d81436724ccac240d58ab16b78f3024e7aeab2d5bb7)
