# Mini-KI-Anonymisierer

Lebenslauf-Stationen anonymisieren, direkt auf dem Handy, ohne Server.

- Feste Regeln: Telefon, E-Mail, Links, IBAN, Geburtsdatum, Straße, PLZ + Ort, „Herr/Frau + Name“, Firmen mit Rechtsform
- KI-Modell `Xenova/bert-base-multilingual-cased-ner-hrl` (transformers.js, ca. 170 MB, einmalig geladen): Personen, Firmen, Orte
- Prüfung von Hand, dann Ersetzen durch nummerierte Platzhalter ([FIRMA 1], [PERSON 1] …)
- Kein Text verlässt das Gerät. Zuordnung nur im Arbeitsspeicher.

Beispiel-Stationen in der App sind erfunden.
