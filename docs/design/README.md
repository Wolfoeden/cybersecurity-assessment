# Design-Übergabe

Stand 10.12.2026. Quelle ist Romans Design-Canvas (privat). Dieser Ordner enthält nur Doku, Stylesheets und Screenshots. Am Code des Repos ist nichts geändert.

## Inhalt

| Pfad | Was |
|------|-----|
| `tokens.css` | Farben, Schrift, Maße. Hell, Dunkel und System über `data-theme` am `<html>` |
| `components.css` | Karte, Schaltflächen, Etiketten, Kopfzeile, Antwortoption, Nachweis-Feld, Darstellungsumschalter, Bewertung, Nachweisstufe |
| `motion.css` | Bewegungen: Speichern, Später fortsetzen, Merken, Zählwerk, Weiter-Karte, Abhaken, Link senden |
| `screens/` | Screenshots aller Boards und wichtiger Zustände, 1440 px breit |
| `canvas/` | Quelltext der Boards als Referenz für Aufbau, Texte, Zustände und Logik |

## So arbeitest du damit

1. `tokens.css`, `components.css` und `motion.css` in die Web-App (React/Vite) übernehmen. Klassennamen beibehalten, dann passen Screens, Quellen und Code zusammen.
2. Pro Screen die Datei unter `canvas/` lesen. Format: HTML mit `{{Werten}}`, `<sc-if>` für Bedingungen, `<sc-for>` für Listen. Die Logik steht in `class Component extends DCLogic`: `renderVals()` liefert die angezeigten Werte, `setState()` ändert den Zustand. Das ist nicht direkt lauffähig. Bitte in React-Komponenten übertragen.
3. Board-spezifisches CSS steht im `<style>` der jeweiligen Datei.
4. Icons: `lucide-react`. In den Boards stehen sie als Inline-SVG im Lucide-Stil.
5. Texte wörtlich aus den Boards übernehmen. Was fehlt, bleibt als `[Platzhalter]` stehen. Keine erfundenen Namen, Beträge oder Daten.
6. Logo: nicht im Repo, die Marke wird gesondert freigegeben. Bis dahin die Wortmarke `XPORTAL` als Text.

## Screens

Reihenfolge = Reihenfolge der Umsetzung. 1 bis 5 sind der durchgängige Fall, 6 bis 8 kommen danach.

### Kunde

**1. Umfang bestätigen und Honorar hinterlegen** · `canvas/Kunde-Auftrag.dc.html`

![Umfang](screens/kunde-1-umfang.png)

**2. Assessment, Frage für Frage** · `canvas/Kunde-Fragen.dc.html`

Erst zehn Fragen zur Einordnung, daraus ergeben sich Schutzbedarf, Module und Prüftiefe. Danach nur die passenden Kontrollen. Zu jeder Kontrolle ein bewegtes Beispiel, wie ein guter Nachweis aussieht. In der Einordnung geht eine Einfachauswahl nach 360 ms selbst weiter, Mehrfachauswahl und Schutzbedarf über „Weiter“. Bei Kontrollen geht es immer über „Weiter“. Der Kunde kann jederzeit zwischenspeichern und später fortsetzen. Der Stand liegt im Fall, nicht nur im Browser.

| Start | Einordnung (Text maskiert) | Kontrolle mit Beispiel |
|---|---|---|
| ![](screens/kunde-2-fragen-start.png) | ![](screens/kunde-3-fragen-einordnung.png) | ![](screens/kunde-4-fragen-kontrolle.png) |

| Nachweis angefügt, gemerkt | Zwischenstand | Willkommen zurück |
|---|---|---|
| ![](screens/kunde-5-fragen-nachweis.png) | ![](screens/kunde-6-fragen-zwischenstand.png) | ![](screens/kunde-7-fragen-fortsetzen.png) |

**3. Bericht, Datei prüfen, Auszahlung** · `canvas/Kunde-Bericht.dc.html`

![Bericht](screens/kunde-8-bericht.png)

### Senior und Admin

**4. Fälle** · `canvas/Pruefer-Faelle.dc.html` · Props `rolle` (Senior, Admin) und `modus` (hell, dunkel, system)

| Hell | Dunkel |
|---|---|
| ![](screens/pruefer-1-faelle.png) | ![](screens/pruefer-2-faelle-dunkel.png) |

**5. Arbeitsplatz mit Serafin** · `canvas/Pruefer-Arbeitsplatz.dc.html`

Gleicher Aufbau wie beim Kunden: Fortschritt oben, Karte links, Hilfe rechts. „Übernehmen und weiter“ wird erst aktiv, wenn Bewertung, Nachweisstufe und Feststellung gesetzt sind. Serafin schlägt vor, der Senior entscheidet.

| Offen | Bewertet | Dunkel |
|---|---|---|
| ![](screens/pruefer-3-arbeitsplatz.png) | ![](screens/pruefer-4-arbeitsplatz-bewertet.png) | ![](screens/pruefer-5-arbeitsplatz-dunkel.png) |

### Pioniere (nach dem durchgängigen Fall)

**6. Anmeldung** · `canvas/Pionier-Anmeldung.dc.html`

![Anmeldung](screens/pionier-1-anmeldung.png)

**7. Profil, Auswertung, Weg zur Senior-Rolle** · `canvas/Pionier-Profil.dc.html` · Prop `stand` (Profil, Auswertung, Freigegeben, Lizenz aktiv)

| Profil | Eingereicht |
|---|---|
| ![](screens/pionier-2-profil.png) | ![](screens/pionier-3-profil-eingereicht.png) |

**8. Eigene Kunden und Lizenz** · `canvas/Pionier-Auftraege.dc.html`

![Eigene Kunden](screens/pionier-4-eigene-kunden.png)

### Grundlagen

| Bausteine · `Main.dc.html` | Einstellungen · `Einstellungen.dc.html` | Bewegung · `Bewegung.dc.html` |
|---|---|---|
| ![](screens/grundlagen-bausteine.png) | ![](screens/grundlagen-einstellungen.png) | ![](screens/grundlagen-bewegung.png) |

## Rollen

- **Kunde**: beantwortet die Fragen, lädt Nachweise hoch, hinterlegt das Honorar, lädt den Bericht, gibt die Auszahlung frei.
- **Senior**: Lizenznehmer. Bearbeitet seine Fälle und prüft seine eigenen Kunden.
- **Admin**: XPORTAL-Team. Sieht alle Fälle, verwaltet Pioniere und Lizenzen. Lizenznehmer haben keinen Admin-Zugang.
- **Pionier**: meldet sich an, legt ein echtes Profil an (LinkedIn: Name, Titel, frühere Arbeitgeber; GitHub: öffentliche Projekte; den Rest beschreibt er selbst), reicht es zur Auswertung ein, erwirbt die Lizenz und ist danach Senior. Er gewinnt seine Kunden selbst und lädt sie ein. Es gibt keine Bewerbung und keine Zuweisung von Aufträgen.
- Es gibt keine Junior-Rolle.

## Regeln aus Romans Rückmeldungen

- Kurze Texte. Keine erklärenden Werbetexte.
- Prüferseiten so ruhig und sauber wie die Kundenansicht. Darstellungsumschalter System · Hell · Dunkel sichtbar in der Kopfzeile.
- Karten nebeneinander gleich hoch. Wechselnde Inhalte mit fester Höhe, Knöpfe an fester Stelle. Nichts springt.
- Keine internen Codes wie E0 bis E4 in der Oberfläche, nur die Statusbegriffe unten.
- Kein Knopf, der Eingaben verwirft. „Von vorn“ gibt es nicht.
- Bewegung bleibt drin. Nur bei `prefers-reduced-motion` auf Farbwechsel reduzieren.
- Beispielnachweise je Kontrolle als bewegte Grafik, einheitlich aufgebaut.
- Sprache Deutsch und Englisch, Darstellung System, Hell, Dunkel (Board Einstellungen).

## Statusbegriffe

Für alle Rollen gleich. Zuständigkeit und nächste Aktion kommen aus der Fall-API. Farbe = Klasse aus `components.css`.

| Gruppe | Deutsch | English | Farbe |
|---|---|---|---|
| Zuständigkeit | Aktion erforderlich | Action required | `ok` |
| | In Prüfung | In review | `info` |
| | Wartet auf Freigabe | Awaiting approval | `attn` |
| | Abgeschlossen | Completed | `mute` |
| Zahlung und Nachweis auf Cardano | Transaktion ausstehend | Transaction pending | `attn` mit Ladekreis |
| | Honorar hinterlegt | Fee in escrow | `ok` |
| | Bericht verankert | Report anchored | `ok` |
| | Ausgezahlt | Paid out | `ok` |
| | Rückerstattung ab [Datum] | Refund from [date] | `info` |
| | Netzwerk nicht erreichbar | Network unavailable | `bad` |
| Nachweisstufe | Kein Nachweis | No evidence | `mute` |
| | Selbstauskunft | Self-declaration | `mute` |
| | Dokument eingereicht | Document submitted | `info` |
| | Dokument geprüft | Document verified | `ok` |
| | Wirksamkeit getestet | Effectiveness tested | `ok` |
| Bewertung (nur Prüfteam bis zur Freigabe) | Erfüllt | Met | `ok` |
| | Teilweise erfüllt | Partially met | `attn` |
| | Nicht erfüllt | Not met | `bad` |
| | Nachweis unzureichend | Insufficient evidence | `attn` |
| | Nicht anwendbar | Not applicable | `mute` |

Cardano-Zustände werden erst nach bestätigter Transaktion grün.

## Maße

Kopfzeile 64 px, Logo 112 px. Inhalt höchstens 1200 px breit. Karten: Innenabstand 24 px, Ecken 16 px. Felder in Karten: 16 px, Ecken 12 px. Schaltflächen 44 px hoch, Hauptaktion 48 px. Abstände 8, 12, 16, 24 px. Schrift Geist 300, 400, 500; Geist Mono für Codes, Dateinamen und Prüfwerte.

## Wissensbasis

Die Fragen kommen nur aus der 3PA-Wissensbasis (schema_version 1.0.0). Sie ist nicht Teil dieses öffentlichen Repos. In `canvas/Kunde-Fragen.dc.html` ist der Katalog deshalb geleert (`kat()`), und die Beispielnachweise (`exCfg()`) enthalten nur A6.2.2 als Muster. Die Screenshots zeigen A6.2.2 als einziges Beispiel, der Einordnungs-Screenshot ist maskiert. Ob und wie die Wissensbasis ins Repo kommt, entscheidet Roman.

## Abweichungen zu `docs/Architektur-und-Sprintplan.md`

Den Plan habe ich nicht geändert. Diese Punkte bitte mit Roman klären:

- Der Plan nennt Junior-Zuweisung für die nächste Ausbaustufe. Im Design gibt es keinen Junior, sondern Kunde, Senior, Admin und Pioniere mit Lizenz.
- Der Plan sieht die Admin-Oberfläche später vor. Im Design hat die Fälle-Liste eine Admin-Ansicht. Für den durchgängigen Fall reicht die Senior-Ansicht.
- Der Plan spricht von zwei Fragen und Beispielmaterial. Das Design zeigt den Fragebogen aus der Wissensbasis und nur Platzhalter, keine Beispieldaten. Womit die Demo bestückt wird, legt Roman fest.

## Offen

- Lizenz: Preis, Zeitraum, Zahlungsweg (`[Betrag]`, `[Zeitraum]`).
- Wer die Pionier-Profile auswertet und wie das Ergebnis zugestellt wird.
- Freigabe von Logo und Marke für dieses Repo.
- Englische Texte für alle Screens. Bisher sind nur die Statusbegriffe zweisprachig.
