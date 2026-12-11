# Assessment-Escrow im Devnet

Bestätigte Regeln für den Devnet-Prototyp. Kunden und Prüfer verwenden getrennte Test-Wallets. Beim Finanzieren werden Betrag, Empfänger, Rückzahlungsadresse, Auftragsreferenz und Lieferfrist festgelegt.

| Ereignis | Berechtigung und Ergebnis |
|---|---|
| Hinterlegen | Der Kunde sperrt das vereinbarte Honorar. |
| Liefern | Der zugeordnete Prüfer registriert vor Ablauf der Lieferfrist einmalig den SHA-256 der freigegebenen PDF. Die Lieferung referenziert den finanzierten Auftrag. Das Honorar bleibt gebunden. |
| Annehmen | Der Kunde bestätigt konkret diese Lieferung per Wallet. Das hinterlegte Honorar geht vollständig an den vereinbarten Prüfer. |
| Lieferfrist verpasst | Der Kunde kann den finanzierten, bis dahin offenen Auftrag ohne registrierte Lieferung ab Fristablauf zurückfordern. Der Vertrag bindet die Auszahlung an seine vereinbarte Rückzahlungsadresse. |
| Lieferung strittig oder Kunde reagiert nicht | Ab Ablauf der Annahmefrist entscheidet ausschließlich die vor Einzahlung benannte Schiedsstelle. Sie spricht das volle Honorar entweder dem Kunden oder dem Prüfer zu. Vor der Frist kann der Kunde die Lieferung annehmen. |

Der Dokumentfingerprint ist SHA-256 über die finalen PDF-Bytes. Auftrags-ID, Version, Netzwerk, bestätigte Transaktion und ausstellende Prüfer-Wallet gehören als getrennte Angaben zum Beleg. Für die spätere Prüfung auf der Website wird die ausgewählte Datei lokal gehasht. Ein Vergleich mit einem eingegebenen Hash belegt die Übereinstimmung mit diesem Wert. Eine bestätigte Ausstellung setzt zusätzlich den Abgleich mit der zugehörigen Transaktion und dem erwarteten Aussteller voraus. Für einen UVerify-Beleg bietet das SDK die Abfrage anhand von Transaktions-ID und Hash. [UVerify-SDK](https://docs.uverify.io/sdk/typescript)

Der Devnet-Test verwendet einen synthetischen PDF-Bericht und einen eigenen On-Chain-Beleg auf der lokalen Chain. Ein UVerify-Zertifikat setzt eine separate Ausstellung im entsprechenden Netzwerk voraus. Unabhängige Testaufträge für Auszahlung und Rückzahlung durchführen. Für den Nachweis Netzwerk, Finanzierungsreferenz, Liefertransaktion, SHA-256 und bestätigte Ausgabebeträge festhalten. Eine um ein Byte veränderte Kopie muss beim Vergleich durchfallen.

## Portal auf bestehenden XPORTAL-Fällen (Preprod)

Stand 11.12.2026. Der Kunde hinterlegt das Honorar nach der Bestätigung des Prüfumfangs und vor der ersten Antwort. Das Portal baut die Einzahlung mit der Kunden-Wallet als Zahler. Der Kunde signiert sie in seiner Wallet. Die Auftragsreferenz ist SHA-256 über `xportal-assessment:` und die Fallnummer.

| Angabe | Wert |
|---|---|
| Honorar | 1000 tADA |
| Empfänger (`assessor`) | XPORTAL-Wallet für den Prüfer. Prüfer haben auf Preprod keine eigene Wallet. |
| Schiedsstelle (`arbitrator`) | von der Projektleitung benannte Preprod-Wallet |
| Lieferfrist, Annahmefrist | 30 Tage ab Einzahlung, 14 Tage danach (Vorgabe, anpassbar) |

Empfänger und Schiedsstelle müssen verschiedene Schlüssel haben. Der Validator lehnt sonst jede Auszahlung ab, auch die Rückzahlung. Lieferung und Auszahlung sind für diese Fälle noch nicht angebunden.
