# Lokaler Import ab 16.12.

Diese Variante ersetzt den automatischen Flex-Abruf und die Kursabfrage im interaktiven Daily Review. Vor dem Deployment 20261216010000_review_packages.sql nach der V3-Migration ausführen. Die Anmeldung bestimmt den Besitzer jedes Pakets. Der eigentliche Journaltext bleibt im bisherigen Single-User-Modell.

Am passenden Handelstag „Review-Daten importieren“ wählen oder die Datei auf die gestrichelte Fläche ziehen. Datum und Stand prüfen und den Import bestätigen. Ein Paket ist ein vollständiger Tagesstand. Neue Versionen bleiben zusätzlich im Archiv. Doppelte Dateien werden übersprungen. Nur das zuletzt importierte Paket wird angezeigt. Keine privaten Pakete ins Git-Repository legen.

Vollständige Anleitung für das befüllende Modell: docs/DATEN-BEFUELLUNG.md. Format v1 siehe web/src/lib/review-package.ts. UTC-Zeitstempel für Fills, Handelstag in New York, Kerzenstart in Unix-Millisekunden. Negative Stückzahl bei Verkauf. Provision als Kostenbetrag. Tagesdaten und m5 ungeadjustiert. Maximal 800 KB pro Datei. Stop nur bei eindeutiger Referenz pro Symbol. Kein Live-Feed. Für einen neuen Stand erneut importieren.
