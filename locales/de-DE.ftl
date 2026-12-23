# Deutsche Übersetzung. en-US.ftl ist die Quelle der Wahrheit für Nachrichten-
# schlüssel; fehlt hier einer, greift die Kette (de-AT → de-DE → en-US), statt
# den rohen Schlüssel anzuzeigen.
#
# Anrede: unpersönlich, wo es geht ("Ordner öffnen…"), sonst Sie-Form. Fachwörter
# aus dem LaTeX- und Zotero-Umfeld bleiben englisch, weil sie in der Praxis so
# heißen — "Preamble" wird zu "Präambel", "SyncTeX" bleibt SyncTeX.
#
# Siehe docs/adr/0011-localisation.md

## Anwendung

app-name = yaz
app-tagline = Aus Ideen und Quellen werden Aufsätze.

## Dateisystemfehler — Schlüssel aus yaz-core::Error::message_key()

error-fs-not-found = { $path } wurde nicht gefunden.
error-mcp-listen = Der Agenten-Server konnte nicht starten: { $detail }
error-mcp-no-project = Erst ein Paper öffnen, damit die KI weiß, an welchem sie arbeitet.
error-mcp-not-running = Die KI-Verbindung läuft nicht.
error-mcp-client-config = Die Verbindungsdatei für die KI konnte nicht geschrieben werden: { $detail }
error-plugin-manifest = In diesem Ordner liegt eine manifest.json, die nicht als Plugin gelesen werden konnte.
error-plugin-repository = Dieses Plugin nennt ein Repository, mit dem yaz nichts anfangen kann: { $detail }
error-plugin-update-check = Das Repository des Plugins war nicht erreichbar: { $detail }
error-fs-outside-root = { $path } liegt außerhalb von { $root }, worauf dieser Vorgang beschränkt ist.
error-fs-undecodable = { $path } ließ sich nicht als Text lesen. Möglicherweise ist es eine Binärdatei oder verwendet eine nicht unterstützte Kodierung.
error-fs-conflicting-write = { $path } wurde außerhalb von yaz geändert, seit Sie es geöffnet haben. Jetzt zu speichern würde diese Änderungen verwerfen.
error-fs-io = Beim Lesen oder Schreiben von { $path } ist etwas schiefgegangen.
error-fs-too-large = Zu groß, um es in einem Stück zu packen: { $detail }
error-no-dialog = Hier gibt es keinen Speichern-Dialog für { $detail }.

## Übersetzung des Dokuments

compile-run = Übersetzen
compile-running = Wird übersetzt…
compile-running-note = Wird übersetzt… Beim ersten Übersetzen auf einem Rechner werden die benötigten TeX-Dateien geladen, das kann einige Minuten dauern.
compile-running-seconds = Wird übersetzt… { $seconds } s
compile-succeeded = In { $seconds } s übersetzt.
compile-failed = Übersetzung fehlgeschlagen.
compile-diagnostics-count = { $count } Fehler
compile-diagnostics =
    { $count ->
        [one] 1 Problem
       *[other] { $count } Probleme
    }
completion-package-known = yaz kennt dieses
completion-label-section = Abschnitt
completion-label-figure = Abbildung
completion-label-table = Tabelle
completion-label-equation = Gleichung
completion-label-chapter = Kapitel
completion-label-appendix = Anhang
completion-label-listing = Listing
compile-engine-unavailable = Dieses Projekt ist auf { $engine } eingestellt, was nicht installiert ist. Installieren Sie eine TeX-Distribution oder stellen Sie das Projekt auf die eingebaute Tectonic-Engine um.

## Engines

settings-engine = Engine
settings-engine-help = Wird in yaz.toml gespeichert, damit Mitautorinnen und Mitautoren genauso übersetzen wie Sie.
engine-tectonic-not-built = In dieser yaz-Fassung nicht enthalten. Sie muss einkompiliert werden — eine Einstellung kann sie nicht nachrüsten.
engine-system-not-installed = Auf diesem Rechner nicht installiert.
engine-unavailable-suffix = nicht verfügbar

## LaTeX-Installationen

settings-group-latex-installs = Installationen
latex-install-path = Installation
latex-install-none = Noch keine Installation hinzugefügt.
latex-install-remove = Entfernen
latex-install-remove-action = Entfernen
latex-install-scan = Nach Installationen suchen
latex-install-scan-help = Sucht an den Stellen, an denen sich TeX Live oder MiKTeX üblicherweise selbst installieren.
latex-install-scan-action = Suchen
latex-install-scan-busy = Wird gesucht …
latex-install-scan-none = Keine neuen Installationen gefunden.
latex-install-candidate = Gefunden
latex-install-candidate-add = Hinzufügen
latex-install-add-action = Hinzufügen
latex-install-add-manual = Installation manuell hinzufügen
latex-install-add-manual-empty = Kein Ordner ausgewählt
latex-install-add-help = Wählen Sie den Ordner mit pdflatex, xelatex, lualatex oder latexmk.
latex-install-not-found = In diesem Ordner wurde keine LaTeX-Engine gefunden.
latex-install-status-verified = Soeben geprüft
latex-install-status-unverified = In dieser Sitzung noch nicht geprüft
latex-install-status-missing = Unter diesem Pfad nicht mehr gefunden

## Zotero — Schlüssel aus yaz-zotero::ActiveSource::status_key()

zotero-source-better-bibtex = Zotero: über Better BibTeX verbunden
zotero-source-local-api = Zotero: verbunden
zotero-source-exported-bib = Zotero: offline — es wird eine exportierte .bib gelesen
zotero-source-sqlite = Zotero: offline — die Bibliotheksdatenbank wird gelesen
zotero-source-web = Zotero: über zotero.org verbunden – Stand der letzten Synchronisierung
zotero-source-none = Zotero: nicht verfügbar
zotero-keys-generated = Die Zitationsschlüssel stammen von yaz, weil Better BibTeX nicht verfügbar ist. Sie können von denen Ihrer Mitautorinnen und Mitautoren abweichen.

## Plugin-Berechtigungen — Schlüssel aus
## yaz-plugin::Capability::description_key()

capability-fs-project-description = Dateien in diesem Projekt lesen und ändern.
capability-fs-read-description = Dateien an einem bestimmten Ort außerhalb dieses Projekts lesen.
capability-fs-write-description = Dateien an einem bestimmten Ort außerhalb dieses Projekts ändern.
capability-net-description = Ins Internet gehen, beschränkt auf { $hosts }.
capability-process-description = Programme auf Ihrem Rechner ausführen: { $binaries }.
capability-mcp-client-description = Mit den von Ihnen verbundenen Werkzeugen sprechen: { $servers }.
capability-zotero-description = Ihre Zotero-Bibliothek lesen.
capability-obsidian-description = Ihren Obsidian-Vault lesen.
capability-clipboard-description = Die Zwischenablage lesen und ändern.
capability-notifications-description = Systembenachrichtigungen anzeigen.
capability-shell-open-description = Links und Dateien mit Ihren anderen Anwendungen öffnen.
capability-credential-description = Eine Anmeldung für diesen Dienst im Schlüsselbund des Systems ablegen.
capability-vcs-description = Versionen der genannten Dateien in der Versionsverwaltung des Projekts speichern, in deinem Namen.

## Plugin-Verwaltung

plugin-install-title = { $name } installieren?
plugin-install-capabilities = Dieses Plugin verlangt:
plugin-install-unreviewed = Dieses Plugin wurde von niemandem geprüft. Installieren Sie nur Plugins von Anbietern, denen Sie vertrauen.
plugin-update-new-capabilities = { $name } verlangt Rechte, die es vorher nicht hatte. Prüfen Sie sie vor dem Aktualisieren.
plugin-error = { $name } funktioniert nicht mehr.
plugin-error-disable = { $name } deaktivieren

## Arbeitsbereich

workspace-open-project = Ordner öffnen…
workspace-no-project = Noch kein Ordner geöffnet.
workspace-no-files = Keine .tex-Dateien in diesem Ordner.
workspace-no-file-open = Wählen Sie eine Datei, um zu schreiben.
workspace-entry = Hauptdatei

## Editor

editor-mode-source = Quelltext
editor-mode-visual = Visuell
editor-vim-mode = Vim
editor-loading = Wird geöffnet…

## PDF

pdf-empty = Übersetzen Sie das Dokument, um es hier zu sehen.
pdf-zoom-reset = Zurück zur Seitenbreite (Strg+0)
pdf-showing = { $file } wird angezeigt – nicht das übersetzte Dokument
pdf-stale = Vor Ihren letzten Änderungen erstellt – übersetzen Sie neu, um es zu aktualisieren.
pdf-download = PDF herunterladen

## Einstellungen

settings-appearance = Erscheinungsbild
settings-theme = Theme
settings-colour-mode = Farbmodus
settings-colour-mode-system = Wie das System
settings-colour-mode-light = Hell
settings-colour-mode-dark = Dunkel
settings-interface-locale = Sprache der Oberfläche
settings-document-locale = Sprache des Dokuments
settings-document-locale-help = Die Sprache, in der Sie schreiben. Unabhängig von der Oberfläche — sie steuert Rechtschreibprüfung, Silbentrennung und Anführungszeichen.
settings-check-for-updates = Nach Aktualisierungen suchen
settings-check-for-updates-help = Fragt bei GitHub nach, ob es eine neuere Fassung gibt.

## Auswahllisten

picker-placeholder = Tippen zum Filtern
picker-empty = Nichts anzuzeigen
picker-loading = Wird geladen…
picker-failed = Die Liste konnte nicht geladen werden

## Plugin-Laufzeit

plugin-error-not-loaded = Dieses Plugin ist nicht geladen.
capability-error-not-declared = Das Plugin hat dafür keine Erlaubnis verlangt.
capability-error-not-granted = Sie haben dem Plugin dafür keine Erlaubnis erteilt.
capability-error-out-of-scope = Das liegt außerhalb dessen, was das Plugin erreichen darf.

## Zotero — Befehle

zotero-command-cite = Aus Zotero zitieren
zotero-command-cite-description = Ihre Zotero-Bibliothek durchsuchen und eine Zitation einfügen.
zotero-command-quote = Markierte Stelle zitieren
zotero-command-quote-description = Eine in Zotero markierte Stelle samt Zitation einfügen.
zotero-citation-show = In Zotero zeigen
zotero-command-reveal = Quelle in Zotero zeigen
zotero-command-reveal-description = Die Quelle der Zitation unter dem Cursor in Zotero auswählen, oder das PDF an der Markierung öffnen, wenn der Satz mit \ai[…] oder \proofed[…] markiert ist.
zotero-command-reveal-highlight = Markierung in Zotero zeigen
zotero-command-reveal-highlight-description = Das PDF in Zotero an der Markierung öffnen, auf der der Satz unter dem Cursor beruht – für Sätze mit \ai[…] oder \proofed[…].
zotero-command-reconnect = Erneut mit Zotero verbinden
zotero-command-reconnect-description = Erneut nach einem laufenden Zotero suchen und sonst auf die Bibliothek auf der Festplatte zurückfallen.

## Zotero — Auswahllisten

zotero-picker-source-title = Quelle wählen
zotero-picker-source-placeholder = Nach Titel oder Autorin suchen
zotero-picker-source-empty = Nichts in Ihrer Bibliothek passt dazu
zotero-picker-passage-title = Markierte Stelle wählen
zotero-picker-passage-placeholder = Stellen filtern
zotero-picker-passage-empty = Keine Stelle passt dazu
zotero-page-label = S. { $page }

## Zotero — Hinweise

zotero-notice-no-editor = Öffnen Sie zuerst ein Dokument.
zotero-notice-unavailable = Unter { $detail } wurde keine Zotero-Bibliothek gefunden.
zotero-notice-no-annotations = In dieser Quelle haben Sie nichts markiert.
zotero-notice-no-quotable-annotations = Diese Quelle enthält Markierungen, aber keine davon ist zitierbarer Text.
zotero-notice-generated-key = { $key } eingefügt. Dieser Schlüssel stammt von yaz und kann von dem Ihrer Mitautorinnen und Mitautoren abweichen.
zotero-notice-no-citation-here = Setze den Cursor auf eine Zitation, um sie in Zotero zu zeigen.
zotero-notice-sentence-cites-nothing = Dieser Satz zitiert keine Quelle und nennt keine Markierung, daher gibt es dazu nichts in Zotero.
zotero-notice-citation-not-in-library = Kein Eintrag in deiner Zotero-Bibliothek hat den Zitierschlüssel { $key }.
zotero-notice-highlight-not-in-library = Die Markierung { $key } ist (noch) nicht in deiner Zotero-Bibliothek. Ist sie neu, hat die Kopie auf diesem Rechner sie vielleicht noch nicht.
zotero-notice-no-highlight-here = Der Cursor steht in keinem Satz mit \ai[…] oder \proofed[…], daher gibt es keine Markierung zu zeigen.
zotero-tool-search-library = Die Zotero-Bibliothek der Autorin oder des Autors nach Titel, Person oder Jahr durchsuchen. Liefert Eintrags- und Zitierschlüssel jeder Quelle.
zotero-tool-list-highlights = Die Markierungen einer Quelle (per Eintragsschlüssel) auflisten: Schlüssel, Textstelle, Kommentar und Seite jeder Markierung, und ob eine KI sie gesetzt hat.
zotero-tool-add-to-bibliography = Eine Quelle in die .bib-Datei des Papers aufnehmen, falls sie fehlt, und den Zitierschlüssel für \cite zurückgeben. Braucht die Schreiberlaubnis.
zotero-notice-reveal-failed = Zotero konnte bei dieser Quelle nicht geöffnet werden.

## Zotero — Arten von Markierungen

zotero-annotation-highlight = Hervorhebung
zotero-annotation-note = Notiz
zotero-annotation-image = Bild
zotero-annotation-ink = Zeichnung
zotero-annotation-underline = Unterstreichung
zotero-annotation-other = Sonstiges

## Zotero — wo die Bibliothek gefunden wurde

zotero-datadir-configured = dem Ordner, den Sie gewählt haben
zotero-datadir-profile = dem Ordner, auf den Ihr Zotero-Profil zeigt
zotero-datadir-convention = dem üblichen Zotero-Ordner

## Zotero — Fehler

zotero-error-no-library = Es wurde keine Zotero-Bibliothek gefunden.
zotero-error-unsupported-schema = Diese Zotero-Bibliothek stammt von einem neueren Zotero, als yaz versteht, und wurde deshalb nicht gelesen.
zotero-error-unsupported-journal = Diese Zotero-Bibliothek legt die letzten Änderungen getrennt ab; yaz hätte nur einen veralteten Stand gelesen.
zotero-error-not-running = Zotero läuft nicht.
zotero-error-cannot-launch = Zotero konnte nicht gestartet werden. Möglicherweise ist es nicht dort installiert, wo yaz gesucht hat.
zotero-error-cannot-open = Zotero konnte nicht bei diesem Eintrag geöffnet werden. Auf diesem Computer öffnet nichts zotero://-Links.
zotero-error-unexpected-response = Zotero hat auf eine Weise geantwortet, die yaz nicht versteht.
zotero-error-http = Zotero war nicht erreichbar.
zotero-error-database = Ihre Zotero-Bibliothek ließ sich nicht lesen.
zotero-error-io = Eine Datei ließ sich nicht lesen oder schreiben.
zotero-error-item-not-found = Dieser Eintrag ist nicht mehr in Ihrer Zotero-Bibliothek.

## Zotero — die laufende Verbindung

zotero-live-available = Mit Zotero verbunden
zotero-live-not-running = Zotero läuft nicht
zotero-live-api-disabled = Zotero läuft, aber seine lokale Schnittstelle ist ausgeschaltet
zotero-live-api-disabled-help = Schalten Sie in Zoteros erweiterten Einstellungen „Anderen Anwendungen auf diesem Computer erlauben, mit Zotero zu kommunizieren“ ein, um die Bibliothek live zu lesen.
zotero-live-unexpected = Zotero hat unerwartet geantwortet
zotero-live-key-refused = zotero.org hat den API-Schlüssel abgelehnt
zotero-demoted = Die Live-Verbindung ist ausgefallen; die Bibliothek wird aus einer Kopie auf der Festplatte gelesen.

## Menüleiste

menu-file = Datei
menu-edit = Bearbeiten
menu-view = Ansicht
menu-tools = Werkzeuge
menu-help = Hilfe

menu-file-open-folder = Ordner öffnen…
menu-file-save = Speichern
menu-file-compile = Übersetzen
menu-file-close-project = Projekt schließen
menu-edit-undo = Rückgängig
menu-edit-redo = Wiederherstellen
menu-edit-find = Suchen…
menu-view-vim = Vim-Tasten
menu-view-connections = Verbindungen
menu-tools-engine = Satz-Engine
menu-help-documentation = Dokumentation
menu-help-report-issue = Problem melden
menu-help-about = Über yaz
menu-not-implemented = Das ist noch nicht gebaut.

## Verbindungen

connections-title = Verbindungen
connections-none = Es ist noch nichts eingerichtet.
connections-reconnect = Neu verbinden
connections-zotero = Zotero
connections-obsidian = Obsidian
connections-not-configured = Nicht eingerichtet
connections-reading-offline = Es wird eine Kopie der Bibliothek von der Festplatte gelesen
connections-source = Quelle: { $source }

## Fensterschaltflächen

window-minimise = Minimieren
window-maximise = Maximieren
window-restore = Wiederherstellen
window-close = Schließen
# Shown by a yaz served to a browser, where the folder is on another machine.
web-choose-directory = Ordner auf dem Rechner, auf dem yaz läuft:

## Einstellungen

settings-title = Einstellungen
settings-section-general = Allgemein
settings-section-engine = Satz
settings-section-connections = Verbindungen
settings-group-editor = Editor
settings-group-typesetting = Engine
settings-vim-help = Modales Bearbeiten, im Quelltext wie in der visuellen Ansicht.
settings-engine-no-project = Öffnen Sie ein Projekt, um seine Engine zu wählen. Die Wahl wird pro Projekt gespeichert.

## Verbindungen, Fortsetzung

connections-unknown = Noch nicht verbunden
connections-connect-zotero = Mit Zotero verbinden
connections-reconnect-zotero = Erneut mit Zotero verbinden
connections-zotero-connected = Zotero verbunden
menu-tools-connections = Verbindungen
menu-edit-settings = Einstellungen…

## Arbeitsbereich

workspace-close-tab = Reiter schließen
workspace-tab-menu = Was dieser Tab kann
tab-editor-preview = Vorschau zeigen
tab-editor-source = Quelltext zeigen
tab-editor-wrap = Lange Zeilen umbrechen
workspace-tab-editor = Editor
workspace-tab-pdf = PDF
# Die Ein-Bereich-Ansicht für schmale Bildschirme.
compact-bar = Bereiche und Dokument
compact-pane-side = Gliederung
compact-view-preview = Vorschau
compact-view-source = Quelltext
menu-view-tabs = Reiter
menu-view-reset-layout = Anordnung zurücksetzen

## Menü „Datei“, Fortsetzung

menu-file-open-recent = Zuletzt geöffnet
menu-file-no-recent = Keine zuletzt geöffneten Projekte
compile-start = Übersetzen

## Versionsverwaltung

vcs-title = Versionsverlauf
vcs-enable = Versionen aufzeichnen
vcs-disable = Versionen nicht mehr aufzeichnen
vcs-recording = Versionen werden aufgezeichnet
vcs-not-recording = Versionen werden nicht aufgezeichnet
vcs-unavailable = Auf diesem Rechner ist keine Versionsverwaltung verfügbar
vcs-backend-git = Git
vcs-backend-builtin = In yaz eingebaut (noch nicht fertig)
vcs-settings-backend = Aufzeichnung mit
vcs-settings-backend-help = Git nutzt Ihr eigenes Repository, sodass Branches, Remotes und Hooks weiter funktionieren. Die Versionsverwaltung auszuschalten löscht nie etwas.
vcs-commit-with-message = Version mit eigener Beschreibung speichern…
vcs-commit-placeholder = Was sich geändert hat, und warum
vcs-commit-title = Version speichern
vcs-commit-hint = Lassen Sie das Feld leer, dann beschreibt yaz die Änderungen für Sie.
vcs-committed = Version { $id } gespeichert
vcs-nothing-to-commit = Seit der letzten Version hat sich nichts geändert.
vcs-restore = Diese Version wiederherstellen
vcs-restored = { $id } wiederhergestellt. Speichern Sie eine Version, um sie zu behalten.
vcs-empty = Noch keine Versionen aufgezeichnet.
vcs-uncommitted = Sie haben ungespeicherte Änderungen.
vcs-off-explains = Schalten Sie die Versionsverwaltung ein, um einen Verlauf dieses Projekts zu behalten.
vcs-error-unavailable = Diese Versionsverwaltung ist nicht installiert.
vcs-error-not-initialised = Dieses Projekt steht nicht unter Versionsverwaltung.
vcs-error-would-lose-changes = Speichern Sie zuerst eine Version — das Wiederherstellen würde Änderungen überschreiben, die nirgends aufgezeichnet sind.
vcs-error-not-implemented = Diese Versionsverwaltung ist noch nicht gebaut.
vcs-error-tool = Die Versionsverwaltung hat ein Problem gemeldet.
vcs-error-io = Eine Datei ließ sich nicht lesen oder schreiben.
vcs-error-unknown-backend = Unbekannte Versionsverwaltung.
vcs-error-message = Eine Version braucht eine Nachricht, und keine sehr lange.
vcs-error-paths = Eine Version kann nur Dateien innerhalb des Projekts nennen.
vcs-show-history = Versionsverlauf
vcs-refresh = Aktualisieren
vcs-version-count = Versionen: { $count }
vcs-own-repository = Der Git-Verlauf des Projekts. yaz liest ihn und fügt nur dann eine Version hinzu, wenn Sie hier eine speichern.
vcs-kept-by = Versionen dieses Projekts werden in { $who } gespeichert. yaz zeigt sie an und speichert selbst keine.
vcs-changes = Geänderte Dateien ({ $count })
vcs-no-changes = Seit der letzten Version hat sich nichts geändert.
vcs-versions = Versionen
vcs-show-diff = Änderungen zeigen
vcs-open-file = Öffnen
vcs-own-repository-short = Git-Repository
history-today = Heute
history-yesterday = Gestern
history-file = Datei
history-comparing = { $a } verglichen mit { $b }
history-changes = { $added } hinzugefügt, { $removed } entfernt in dieser Version
history-restore-file = Diese Datei wiederherstellen
history-restore-project = Ganzes Projekt wiederherstellen
history-back = Zurück zum Text
history-loading = Version wird gelesen…
history-unreadable = Diese Datei lässt sich nicht als Text zeigen.
history-all-files = Alle Dateien
history-this-file = Diese Datei
history-compare-hint = Klick auf eine Version zeigt, was sie geändert hat. Umschalt-Klick auf eine zweite vergleicht beide.
history-file-restored = { $file } ist wieder wie in dieser Version. Speichere eine Version, um das zu behalten.
history-open-beside = Versionen neben dem Text zeigen
vcs-diff-failed = Die Änderungen konnten nicht gelesen werden.
vcs-diff-empty = Keine Änderungen am Text (eine Änderung der Rechte oder eine Binärdatei).
vcs-commit-as = Gespeichert als { $name } { $email }
vcs-commit-as-machine = Gespeichert mit der Git-Identität dieses Rechners
vcs-choose-texts = Texte
vcs-choose-all = Alle
vcs-choose-none = Keine
vcs-commit-cancel = Abbrechen
vcs-commit-save = Speichern ({ $count })
vcs-error-kept-elsewhere = Versionen dieses Projekts werden anderswo gespeichert, nicht in yaz.
error-no-project = Öffne zuerst ein Projekt.
error-journal-entry = Dieser Eintrag ist zu groß, um ihn zu merken.
workspace-tab-history = Verlauf

## Formatierte Ansicht und Gliederung

menu-view-rich-text = Vorschau
workspace-tab-outline = Gliederung
workspace-tab-search = Suche
search-empty = Tippen Sie in das Suchfeld, um etwas zu finden.
search-none = Nichts passt zu „{ $query }".
search-found = { $count } in { $files } Datei(en)
search-working = wird noch gelesen …
search-capped = nur die ersten Treffer
search-match-case = Groß-/Kleinschreibung beachten
search-whole-word = Nur ganzes Wort
search-regex = Regulärer Ausdruck
search-replace = Ersetzen
search-replace-toggle = Ersetzen
search-replace-one = Diesen ersetzen
search-replace-all = Alle in dieser Datei ersetzen
search-replaced = { $count } ersetzt
outline-empty = Noch keine Überschriften. Fügen Sie ein \section ein, um die Gliederung zu sehen.
outline-untitled = Abschnitt ohne Titel

## Die Marken, die den Text einfassen

editor-text-start = Anfang des Textes
editor-text-end = Ende des Textes
editor-wrapper-show = Das LaTeX um den Text zeigen
editor-wrapper-hide = Das LaTeX um den Text verbergen

## Ansichten und Zeilennummern

view-mode-rich = Vorschau
view-mode-source = Quelltext
view-mode-show-rich = Das Dokument so zeigen, wie es gelesen wird
view-mode-show-source = Den Quelltext zeigen
menu-view-line-numbers = Zeilennummern
menu-view-line-numbers-off = Keine
menu-view-line-numbers-absolute = Absolut
menu-view-line-numbers-relative = Relativ

## Die Dateiliste

menu-view-files = Dateiliste
files-pin = Dateiliste offen halten
files-unpin = Dateiliste einklappen lassen

## Vom PDF zurück in den Quelltext

synctex-outside-project = Das stammt aus { $path } und liegt außerhalb dieses Projekts.
synctex-compile-first = Erst kompilieren: ohne PDF gibt es nichts zu zeigen.
synctex-pdf-not-own = Erst hier kompilieren: Dieses PDF stammt nicht von yaz, deshalb lässt sich eine Stelle darin nicht zur Quelle zurückverfolgen.
synctex-not-in-pdf = Diese Stelle kommt im PDF nicht vor (etwa ein Kommentar oder die Präambel).

## Erscheinungsbild

settings-theme-help = Ein Theme bringt Hell und Dunkel mit.
settings-interface-locale-help = Die Sprache des Dokuments selbst ist eine Projekteinstellung und wird getrennt gesetzt.
settings-appearance-build = Theme bauen
settings-appearance-build-help = Vom aktuellen Theme ausgehen und ändern, was Ihnen gefällt.
settings-appearance-build-open = Theme bauen…
settings-appearance-install = Theme installieren…
theme-error-manifest = Dieser Ordner enthält kein Theme.
theme-error-modes = Ein Theme muss Hell und Dunkel mitbringen.
theme-installed = { $name } installiert.
theme-exported = Nach { $path } geschrieben.

## Der Theme-Baukasten

theme-builder-title = Theme-Baukasten
theme-builder-name = Name
theme-builder-author = Autorin oder Autor
theme-builder-mode-light = Hell
theme-builder-mode-dark = Dunkel
theme-builder-editing = Sie bearbeiten die { $mode }-Palette. Das Fenster zeigt sie mit.
theme-builder-apply = Dieses Theme verwenden
theme-builder-export = Exportieren…
theme-builder-reset = Von vorn anfangen
theme-builder-close = Schließen
theme-group-surfaces = Flächen
theme-group-text = Text
theme-group-accent = Akzent
theme-group-state = Zustände
theme-group-borders = Ränder
theme-group-editor = Editor
theme-group-syntax = Syntaxhervorhebung
theme-group-pdf = PDF-Ansicht
theme-token-bg-primary = Hintergrund
theme-token-bg-secondary = Bereiche
theme-token-bg-tertiary = Erhöhte Flächen
theme-token-bg-overlay = Dialoge
theme-token-text-primary = Text
theme-token-text-secondary = Nebentext
theme-token-text-muted = Gedämpfter Text
theme-token-accent = Akzent
theme-token-accent-hover = Akzent, überfahren
theme-token-text-on-accent = Text auf Akzent
theme-token-success = Erfolg
theme-token-warning = Warnung
theme-token-error = Fehler
theme-token-border = Ränder
theme-token-border-strong = Kräftige Ränder
theme-token-editor-bg = Editor-Hintergrund
theme-token-editor-gutter-bg = Randspalte
theme-token-editor-cursor = Schreibmarke
theme-token-syntax-command = Befehle
theme-token-syntax-environment = Umgebungen
theme-token-syntax-math = Mathematik
theme-token-syntax-comment = Kommentare
theme-token-syntax-string = Zeichenketten
theme-token-syntax-reference = Verweise
theme-token-pdf-bg = Fläche um die Seite

## Formatierung

format-bold = Fett
format-italic = Kursiv
format-underline = Unterstrichen
format-monospace = Feste Breite
format-small-caps = Kapitälchen
format-quote = Zitat
format-heading-1 = Überschrift 1
format-heading-2 = Überschrift 2
format-heading-3 = Überschrift 3
format-clear = Formatierung entfernen
format-show-in-pdf = Im PDF zeigen
format-bar = Formatierung
format-family = Schrift
format-family-default = Schrift des Dokuments
format-family-textrm = Serif
format-family-textsf = Serifenlos
format-family-texttt = Schreibmaschine
format-size = Größe
format-size-default = Größe des Dokuments
format-size-tiny = Winzig
format-size-scriptsize = Sehr klein
format-size-footnotesize = Fußnote
format-size-small = Klein
format-size-normalsize = Normal
format-size-large = Groß
format-size-Large = Größer
format-size-LARGE = Sehr groß
format-size-huge = Riesig
format-size-Huge = Am größten
format-colour = Textfarbe
format-colour-none = Keine Farbe
format-colour-black = Schwarz
format-colour-red = Rot
format-colour-blue = Blau
format-colour-green = Grün
format-colour-orange = Orange
format-colour-violet = Violett
format-colour-brown = Braun
format-colour-gray = Grau
format-package-added = \usepackage{{ $package }} in { $file } ergänzt
paste-image-unsupported = Diese Art von Bild lässt sich nicht in ein LaTeX-Dokument einfügen.
paste-image-saved = Bild als { $file } gespeichert
paste-image-no-project = Zuerst ein Projekt öffnen — ein eingefügtes Bild wird darin gespeichert.
ribbon-font = Schrift
ribbon-project = Projekt
ribbon-images-directory = Bilder liegen in
ribbon-paragraph = Absatz
titlebar-project-menu = Projekt

## Tastatur

settings-section-keys = Tastatur
keys-suites = Gruppen
keys-suite-core = Grundlegendes
keys-suite-core-help = Speichern, Suchen, Vervollständigen. Lässt sich nicht abschalten.
keys-suite-yaz = yaz
keys-suite-yaz-help = Alles hinter Strg+Leertaste: Ansichten, Übersetzen, Versionen.
keys-suite-word = Word
keys-suite-word-help = Was man aus einer Textverarbeitung schon kennt.
keys-suite-lists = Listen
keys-suite-lists-help = Eingabe beginnt den nächsten Punkt, Tab macht einen Unterpunkt daraus.
keys-list-continue = Nächster Listenpunkt
keys-list-indent = Zum Unterpunkt machen
keys-list-outdent = Eine Ebene herausheben
keys-complete = Vervollständigung vorschlagen
keys-press = Tasten drücken…
keys-unbound = Nicht belegt
keys-reset = Zurücksetzen
keys-conflict = Ein anderes Tastenkürzel belegt diese Tasten.
menu-view-cycle = Nächste Ansicht
menu-view-plain = Einfach
menu-view-continuous = Fortlaufend
menu-view-page = Seite

## Weitere Überschriftenfarben

theme-group-headings = Überschriften
theme-token-heading-0 = Teil
theme-token-heading-1 = Kapitel
theme-token-heading-2 = Abschnitt
theme-token-heading-3 = Unterabschnitt
theme-token-heading-4 = Unter-Unterabschnitt

## Das Menüband

ribbon-title = Menüband
ribbon-layout = Layout
ribbon-document = Dokument
ribbon-work = Arbeit
ribbon-page-setup = Seite einrichten
ribbon-paper = Format
ribbon-orientation = Ausrichtung
orientation-portrait = Hochformat
orientation-landscape = Querformat
ribbon-view = Ansicht
ribbon-vertical = An der Seite
ribbon-title-block = Titelei
ribbon-doc-title = Titel
ribbon-doc-author = Autorin oder Autor
ribbon-doc-date = Datum
ribbon-doc-date-today = Heute

paper-a4paper = A4
paper-a5paper = A5
paper-letterpaper = Letter
paper-legalpaper = Legal
paper-b5paper = B5

language-english = Englisch
language-german = Deutsch
language-french = Französisch
language-spanish = Spanisch
language-italian = Italienisch

## Die Titelleiste

titlebar-autosave-on = Speichert von selbst
titlebar-autosave-off = Von selbst speichern
titlebar-search = Suchen
titlebar-account = Konto
account-menu = Konto von { $name }
account-sign-out = Abmelden

## Die Statusleiste

status-page = Seite { $page } von { $pages }
status-words = { $words } Wörter (geschätzt)
status-zoom = Zoom
status-zoom-set = Zoomstufe festlegen
status-view = Textsatz
status-language-unset = Keine Sprache gesetzt

menu-view-wrap = Lange Zeilen umbrechen
menu-view-comments = Kommentare
menu-view-line-breaks = Explizite Zeilenumbrüche
menu-view-machinery = Dokument-Innereien
menu-view-lock-tables = Tabellen gezeichnet lassen
menu-view-paper = Weißes Papier

## Befehlsgruppen im Menüband

group-project = Projekt
group-document = Dokument
group-history = Verlauf
group-find = Suchen
group-preferences = Einstellungen
group-views = Ansichten
group-panes = Bereiche
group-editing = Bearbeiten
group-connections = Verbindungen
group-versions = Versionen
group-capture = Aufnehmen
group-learn = Lernen
group-about = Über

## Das neu geordnete Menüband

ribbon-start = Start
ribbon-connections = Verbindungen
connections-zotero-group = Zotero
connections-obsidian-group = Obsidian
connections-ai-group = KI
connections-set-up = Verbindung einrichten…
connections-manage = Verbindungen…
connections-manage-group = Einrichtung
connections-tasks-group = Aufgaben
connections-tasks-open = Aufgaben öffnen
connections-tasks-add-selection = Auswahl als Aufgabe hinzufügen
connections-tasks-nothing-selected = Markiere zuerst die Wörter, die zur Aufgabe werden sollen.
connections-tasks-added = Zu den Aufgaben des Papers hinzugefügt.
connections-zotero-not-answering = Zotero antwortet nicht
ribbon-plugins = Plugins
plugins-manage = Plugins…
plugins-manage-group = Einrichtung
connections-use = In der Verbindungsleiste zeigen
connections-use-zotero-help = Aus Zotero zitieren, Markierungen zitieren und von einem Zitat zur Quelle springen.
connections-use-tasks-help = Die Aufgaben dieses Papers, im Aufgaben-Tab und aus der Auswahl.
connections-use-ai-help = Ein KI-Agent, der dieses Paper liest und, wenn du es erlaubst, markierten Text schreibt.
connections-zotero-check = Verbindung
connections-zotero-check-help = Zotero erneut fragen, zum Beispiel nach dem Start oder nach Eingabe eines Schlüssels.
connections-zotero-target = Quellen öffnen in
connections-zotero-target-help = Wohin „In Zotero zeigen“ und „Markierung zeigen“ führen, wenn yaz im Browser läuft. Gilt für diesen Browser.
connections-zotero-target-reader = Leseansicht des Papertools
connections-zotero-target-web = Zotero im Web (zotero.org)
connections-zotero-target-app = Zotero auf diesem Computer
connections-check = Jetzt prüfen
connections-checking = Prüfe…
connections-tasks-status = Status
connections-tasks-none = Kein Aufgabendienst installiert.
connections-tasks-signed-out = Nicht bei { $service } angemeldet.
connections-tasks-linked = { $service }, Liste „{ $list }“.
connections-tasks-unlinked = Bei { $service } angemeldet. Dieses Paper hat noch keine Liste.
connections-tasks-list = Liste dieses Papers
connections-tasks-list-help = Welche Liste der Aufgaben-Tab für das offene Paper zeigt.
connections-obsidian-later = Noch nicht verfügbar.
connections-papertool-group = Papertool
papertool-connected = Verbunden als { $name }, Paper „{ $paper }“.
papertool-not-connected = Nicht verbunden. yaz nutzt seine eigenen Plug-ins. Das Papertool verbindet sich von selbst, wenn yaz darüber geöffnet wird.
papertool-open-settings = Im Papertool öffnen
papertool-project = Projekt
papertool-service-not-ready = { $service }: im Papertool nicht eingerichtet ({ $state }).
papertool-service-tasks = Aufgaben aus dem Papertool
papertool-service-tasks-help = Aus: Der Aufgaben-Tab nutzt das eigene Aufgaben-Plug-in von yaz (Todoist).
papertool-service-formalities = Formalien aus dem Papertool
papertool-service-formalities-help = Grenzen und Regeln des Journals, genutzt von „Formalien prüfen“.
papertool-service-styles = Schreibstile aus dem Papertool
papertool-service-styles-help = Dein Stil und die freigegebenen deiner Co-Autoren, genutzt von „Stil prüfen“.
papertool-service-literature = Literatur aus dem Papertool
papertool-service-literature-help = Das Papertool schreibt die Literaturdatei des Papers. Aus: Die eigene Zotero-Verbindung von yaz pflegt sie.
papertool-service-notes = Notizen aus dem Papertool
papertool-service-notes-help = Die Notizen des Papers.
check-run = Paper prüfen
check-title = Paper-Prüfung
settings-on = An
settings-off = Aus
connections-tasks-add-title = Als Aufgabe hinzufügen
check-count-words = Wörter
check-count-pages = Seiten
check-count-abstractWords = Wörter im Abstract
check-count-references = Quellen
check-count-language = Sprache
check-count-documentClass = Dokumentklasse
check-run-formalities = Formalien prüfen
check-run-style = Stil prüfen
check-start = Prüfen
check-formalities-of = Formalien: { $venue }
check-no-venue = Für dieses Paper ist im Papertool kein Zieljournal eingetragen, daher gibt es nichts zu prüfen.
check-style = Stil
check-against = Wessen Stil
check-against-own = Mein Stil
check-against-all = Alle Autoren
check-again = Erneut prüfen
check-running = Das Papertool prüft das Paper…
check-failed = Die Prüfung lief nicht: { $reason }
check-not-saved = das Paper konnte vorher nicht gespeichert werden
check-nothing = Nichts gefunden.
check-found = { $count } Stellen zum Ansehen.
check-formalities = Formalien
check-formalities-none = Nichts gefunden. Wo im Papertool für das Journal keine Grenzen hinterlegt sind, gibt es nichts zu prüfen.
check-style-of = Stil: { $name }
check-style-missing = Keine Referenztexte dieser Person in der Sprache des Papers.
check-style-none = Nichts fällt auf.
check-high = höher als üblich
check-low = niedriger als üblich
connections-provided-by = Bereitgestellt vom Plugin { $name }, Version { $version }.
connections-ai-connect = KI-Agent verbinden
connections-ai-disconnect = KI-Agent trennen
connections-ai-allow-writing = KI schreiben lassen
connections-ai-forbid-writing = KI nicht mehr schreiben lassen
connections-ai-connected = KI-Verbindung bereit. Claude Code im Ordner dieses Papers starten; es findet yaz über { $file }. Der Agent kann lesen; damit er Text einfügen oder Änderungen vorschlagen darf, „KI schreiben lassen“ klicken. Damit Notizen aus dem Review-Tab direkt in der Sitzung ankommen, so starten: MCP_PROTOCOL_NEGOTIATION=legacy claude --dangerously-load-development-channels server:yaz-notes
connections-ai-disconnected = KI-Agent getrennt. Er kann dieses Paper nicht mehr lesen oder ändern.
connections-ai-writing-allowed = Die KI darf jetzt Text einfügen – nur als \ai[…] markiert, nie \proofed.
connections-ai-writing-forbidden = Die KI kann das Paper nicht mehr ändern.

date-today = Der Tag der Übersetzung
date-on = Ein bestimmter Tag
date-none = Kein Datum

compile-clean = Von Grund auf übersetzen
compile-choose-engine = Übersetzen mit…
compile-open-log = Protokoll öffnen

ribbon-compact = Schmales Menüband
ribbon-more = Weitere Befehle

## Die Dateiliste

files-show-hidden = Versteckte Ordner
files-show-other = Andere Dateitypen
files-show-build = Build-Dateien
files-show-ignored = Ignorierte Dateien
files-dim-build = Build-Dateien dämpfen
files-expand = { $name } öffnen
files-collapse = { $name } schließen
group-files = Dateien

## Ein Dokument bearbeiten, das aus mehreren Dateien besteht

menu-view-joined = Verbundenes Dokument
joined-entered = { $count } Dateien werden als ein Dokument bearbeitet. Beim Speichern wird jede davon geschrieben.
joined-missing = { $count } Dateien werden als ein Dokument bearbeitet. Diese konnten nicht gelesen werden und stehen weiterhin als Befehl im Text: { $missing }
joined-refused = Diese Änderung reicht von einer Datei in die nächste – es gibt keine eine Datei, in die sie gehört. Bitte innerhalb einer Datei bearbeiten.
joined-left = { $file } gehört nicht zum Dokument, die verbundene Ansicht ist daher aus.
joined-save-failed = { $file } konnte nicht gespeichert werden: { $error }
joined-unexpanded = Nicht eingefügt, nicht lesbar: { $missing }
joined-drifted = Das verbundene Dokument passt nicht mehr zu seinen Dateien, Änderungen werden nicht geschrieben. Verbundene Ansicht ausschalten, um wieder einzelne Dateien zu bearbeiten.

## Gemeinsame Sitzung: mehrere Personen in einem Projekt (ADR-0035)

collab-someone = Jemand
collab-agent-name = Claude von { $name }
collab-agent-working = Claude von { $name } schreibt in { $file }…
collab-agent-wrote = Claude von { $name } hat { $file } geändert.
collab-agent-mark = Gerade geschrieben von Claude von { $name }
collab-state-starting = Tritt bei …
collab-state-ready = Geteilt
collab-state-unsent = Geteilt, Änderungen noch nicht gesendet
collab-state-reconnecting = Verbindung wird wiederhergestellt …
collab-state-unavailable = Nicht geteilt
collab-state-restarted = Der Server wurde neu gestartet
collab-state-incompatible = Seite neu laden
collab-read-only = { $file } ist nicht geteilt und kann hier gelesen, aber nicht bearbeitet werden.
collab-drifted = Was auf dem Bildschirm steht, passt nicht mehr zum gemeinsamen Text, Änderungen werden nicht gesendet. Bitte die Seite neu laden.
collab-session-failed = Die gemeinsame Sitzung konnte nicht gestartet werden, der Text kann nur gelesen werden: { $reason }
collab-flush-failed = Der Ordner konnte nicht auf den neuesten Stand gebracht werden, daher wurde nichts übersetzt oder festgehalten: { $error }
collab-restarted = Der Server wurde neu gestartet und hat die gemeinsame Sitzung verloren. Diese Seite hält Änderungen, die nicht gesendet wurden, und kann sie der neuen Sitzung nicht hinzufügen. Bitte kopieren, was gebraucht wird, und die Seite neu laden.
collab-kept = { $file } wurde im Ordner geändert, während darin getippt wurde. Jetzt steht die Fassung aus dem Ordner da; die eigene Fassung bleibt als { $copy } erhalten.
collab-imported = Im Ordner geändert und übernommen: { $files }
collab-refused = Nicht geteilt, weil zu groß oder kein Text: { $files }
collab-compiled = Jemand hat das Dokument übersetzt. Das neue PDF wird angezeigt.
collab-compiled-failed = Jemand hat das Dokument übersetzt; dabei ist kein PDF entstanden.
error-collab-not-shared = Dieser Server teilt keine Projekte. Er muss mit --share gestartet werden.
error-collab-agent-unnamed = Ein Agent hat eine Änderung angekündigt, ohne zu sagen, wessen Agent er ist.
error-collab-unavailable = Die gemeinsame Sitzung war nicht erreichbar.
error-collab-schema = Das gemeinsame Dokument stammt von einem neueren yaz.
error-collab-flush-timeout = Der Ordner konnte nicht rechtzeitig auf den neuesten Stand gebracht werden.

## Erzeugte Verzeichnisse, aus dem Dokument selbst

listing-contents = Inhalt
listing-figures = Abbildungen
listing-tables = Tabellen
listing-glossary = Glossar
listing-bibliography = Literatur
listing-index = Index
listing-theorems = Sätze
listing-compiled = Wird beim Übersetzen erzeugt.
listing-open-contents = Inhalt in der Gliederung anzeigen
listing-open-figures = Abbildungen anzeigen
listing-open-tables = Tabellen anzeigen
listing-open-glossary = Glossar anzeigen
listing-open-bibliography = Literatur anzeigen
listing-open-index = Index anzeigen
listing-open-theorems = Sätze anzeigen
drawing-title = Zeichnung
pagebreak-clearpage = Seitenumbruch
pagebreak-cleardoublepage = Seitenumbruch, auf eine rechte Seite
pagebreak-newpage = Seitenumbruch
pagebreak-pagebreak = Seitenumbruch

## Verweise, Zitate und Glossareinträge, als das dargestellt, was sie bedeuten

reference-kind-heading = Abschnitt
reference-kind-figure = Abbildung
reference-kind-table = Tabelle
reference-kind-equation = Gleichung
reference-kind-unknown = Verweis
reference-undefined = In diesem Dokument ist nichts mit { $key } bezeichnet.
citation-unknown = { $key } steht nicht in der eingelesenen Literaturliste.
glossary-unknown = { $key } ist im Glossar nicht definiert.
heading-label = Bezeichnet mit { $label }
figure-caption-figure = Abbildung { $number }
figure-caption-table = Tabelle { $number }

## Textformate

settings-section-formats = Formate
settings-group-formats = Textformate
settings-formats-help = Jede Textdatei öffnet sich mit Zeilennummern, Umbruch, Vim und Suche. Ein Format ergänzt Hervorhebung und eigene Hilfen; wird eines abgeschaltet, bleibt der einfache Editor – nicht nichts.
format-latex = LaTeX
format-markdown = Markdown
format-toml = TOML
format-yaml = YAML
format-bibtex = BibTeX
format-text = Nur Text

## Das Obsidian-Plugin

obsidian-command-insert-note = Notiz aus dem Vault einfügen
obsidian-pick-note = Notiz auswählen
obsidian-pick-note-filter = Vault durchsuchen…
obsidian-no-notes = Keine Notizen gefunden. Den Vault-Ort unter Verbindungen prüfen.

## Das Learn-Plugin

learn-command-capture = Element als Bild aufnehmen
learn-command-clip = Element als Clip aufnehmen
learn-pick-name = Aufnahme benennen
learn-capturing = Wird aufgenommen…
learn-captured = Gespeichert unter { $path }
learn-failed = Aufnahme fehlgeschlagen: { $error }

# Reading a value out of settings, and choosing a directory.
copy-action = Kopieren
copy-done = Kopiert
copy-show = Anzeigen
copy-hide = Verbergen
path-choose = Auswählen…
path-clear = Löschen

# Der Plugin-Bereich: Installiertes, Entwicklung und MCP.
settings-section-plugins = Plugins
plugins-installed = Installiert
plugins-none = Es sind keine Plugins geladen.
plugins-update-label = Aktualisierungen
plugins-update-action = Nach Aktualisierungen suchen
plugins-update-checking = Wird gesucht…
plugins-update-help = Jedes Plugin nennt selbst, woher seine Veröffentlichungen kommen. Dort fragt yaz nach.
plugins-update-none = Dieses Plugin nimmt keine Aktualisierungen an.
plugins-update-current = Aktuell mit { $version }.
plugins-update-available = Version { $version } ist verfügbar.
plugins-update-unknown = Keine Veröffentlichung gefunden.
plugins-update-unreachable = Das Repository war nicht erreichbar.
plugins-development = Entwicklung
plugins-development-directory = Plugin-Verzeichnis
plugins-development-none = Nichts ausgewählt
plugins-development-help = Ein Plugin, an dem Sie arbeiten — von der Festplatte geladen statt aus einer Veröffentlichung.
mcp-title = Model Context Protocol
mcp-enabled = Einen Agenten yaz steuern lassen
mcp-enabled-help = Hört nur auf diesem Rechner, und nur auf Clients, die das Token senden.
mcp-address = Adresse
mcp-address-help = Tragen Sie dies in die MCP-Konfiguration Ihres Agenten ein.
mcp-token = Token
mcp-token-help = Die gesamte Authentifizierung. Behandeln Sie es wie ein Passwort.
mcp-not-running = Läuft nicht
mcp-tools = { $count } Werkzeuge sind erreichbar.

# Changing a table's shape from the preview.
table-column-add = Spalte dahinter einfügen
table-column-remove = Diese Spalte entfernen
table-column-width = Ziehen, um die Spaltenbreite zu setzen
table-row-add = Zeile darunter einfügen
table-row-remove = Diese Zeile entfernen
table-row-height = Ziehen, um den Abstand nach dieser Zeile zu setzen
table-cell-in-source = Diese Zelle enthält Markup; im Quelltext bearbeiten
table-menu = Tabellenaktionen
table-row-above = Zeile darüber einfügen
table-row-below = Zeile darunter einfügen
table-column-left = Spalte links einfügen
table-column-right = Spalte rechts einfügen
table-clear-cell = Diese Zelle leeren
table-remove = Tabelle löschen

## Das Glossar-Tab des LaTeX-Pakete-Plugins.

latex-packages-glossary-title = Glossar
latex-packages-glossary-empty = Dieses Dokument definiert keine Glossareinträge.
latex-packages-glossary-no-document = Ein Dokument öffnen, um sein Glossar zu sehen.
zotero-notice-drop-unresolved = Ohne Quelle zitiert: Der Drag hat nicht mitgeteilt, aus welchem Eintrag er stammt.

## Verbindung zu Zotero, wenn es nicht läuft.

zotero-connect-title = Zotero läuft nicht
zotero-connect-launch = Zotero starten
zotero-connect-launch-detail = Das Zotero auf diesem Rechner öffnen und dann verbinden.
zotero-connect-online = Bibliothek auf zotero.org verwenden
zotero-connect-online-detail = Noch nicht gebaut — siehe Roadmap des Plugins.
zotero-connect-offline = Weiter aus der lokalen Kopie lesen
zotero-connect-offline-detail = Antwortet derzeit aus { $source }.
zotero-notice-online-later = Die Bibliothek von zotero.org zu lesen ist geplant, aber noch nicht gebaut. Solange antwortet die lokale Kopie.
zotero-notice-launching = Zotero wird gestartet…
zotero-notice-launch-failed = Zotero konnte nicht gestartet werden.
zotero-notice-launch-slow = Zotero startet noch. Nach dem Start erneut verbinden.

## Zitat reparieren, dessen Schlüssel keine Literaturdatei kennt.

bib-fix-title = Dieses Zitat lässt sich nicht auflösen
bib-fix-key = \cite{ "{" }{ $key }{ "}" }
bib-fix-cancel = So lassen
bib-fix-undeclared = Dieses Dokument lädt überhaupt keine Literaturdatei, deshalb kann kein Zitat darin aufgelöst werden.
bib-fix-missing = Dieses Dokument lädt { $file }, was im Projekt nicht vorhanden ist.
bib-fix-absent = { $file } wird geladen und ist vorhanden; dieser Schlüssel steht nur nicht darin.
bib-fix-absent-detail = Die Quelle aus Zotero zitieren oder den Eintrag von Hand ergänzen.
bib-fix-use = Stattdessen { $file } laden
bib-fix-use-detail = Richtet \addbibresource des Dokuments auf diese Datei.
bib-fix-create = { $file } anlegen
bib-fix-create-declared-detail = Legt die leere Datei an, die das Dokument bereits verlangt.
bib-fix-create-detail = Legt die Datei an und ergänzt das passende \addbibresource.
bib-fix-created = { $file } angelegt und das Dokument darauf ausgerichtet.
bib-fix-declared-in = In { $file } eingetragen, wo die Präambel steht.

## Das Zitate-Tab.

workspace-tab-citations = Zitate
citations-empty = Diese Datei zitiert noch nichts.
citations-unresolved = { $count } davon lassen sich nicht auflösen. Zum Nachsehen anklicken.
citations-no-bibliography = Es ist keine Literaturdatei geladen, deshalb kann nichts aufgelöst werden.
citations-not-in-bibliography = Nicht in der Literaturdatei.
citations-uses = { $count }-mal zitiert.
citations-show-in-zotero = In Zotero zeigen
citations-zotero-not-found = Zotero hat keinen Eintrag für { $key }.

## Einstellungen des Zotero-Plugins.

zotero-settings-title = Zotero
zotero-settings-key-scheme = Benennung neuer Einträge
zotero-settings-key-scheme-detail = Unabhängig von der Wahl hält der Eintrag fest, welcher Zotero-Eintrag er ist — eine Quelle wird also nie doppelt geschrieben, auch nicht nach dem Umbenennen des Schlüssels.
zotero-settings-saved = Gespeichert.
zotero-key-scheme-readable = Lesbarer Schlüssel
zotero-key-scheme-readable-detail = meister2021building — im Quelltext lesbar, stimmt aber nicht zwingend mit dem von Mitautoren überein.
zotero-key-scheme-item-key = Zotero-Eintragsschlüssel
zotero-key-scheme-item-key-detail = B8IM9SU5 — kollidiert nie und muss nie umbenannt werden, sagt Lesenden aber nichts.
zotero-key-scheme-better-bibtex = Better-BibTeX-Schlüssel
zotero-key-scheme-better-bibtex-detail = Stimmt exakt mit dem von Mitautoren überein. Benötigt Zotero mit Better BibTeX; sonst wird ein lesbarer Schlüssel verwendet.
zotero-command-refresh = Literaturdatei aus Zotero aktualisieren
zotero-command-refresh-description = Jeden von yaz angelegten Eintrag mit dem aktuellen Stand aus Zotero überschreiben.
zotero-notice-refreshed = { $count } Einträge aus Zotero aktualisiert.
zotero-notice-refresh-missing = { $count } Einträge aktualisiert. In Zotero nicht gefunden und unverändert gelassen: { $keys }
zotero-notice-refresh-failed = Die Literaturdatei konnte nicht aktualisiert werden.
zotero-settings-fields = Inhalt eines Eintrags
zotero-settings-fields-detail = biber ignoriert Felder, die der Stil nicht druckt — mehr zu schreiben ist also unbedenklich, weniger kann dazu führen, dass beim Stilwechsel der Verlag fehlt.
zotero-fields-publication = Verlag, Ort, Auflage
zotero-fields-publication-detail = Woran ein Buch oder ein Bericht zu erkennen ist.
zotero-fields-location = Band, Heft, Seiten
zotero-fields-location-detail = Wo ein Aufsatz innerhalb seines Mediums steht.
zotero-fields-identifiers = DOI, ISBN, URL
zotero-fields-identifiers-detail = Wie das Werk wiederzufinden ist.
zotero-fields-summary = Abstract
zotero-fields-summary-detail = Ein Absatz je Eintrag, den kaum ein Stil druckt.
zotero-settings-comments = Eigene Notiz zu einer Markierung
zotero-settings-comments-detail = Eine in Zotero geschriebene Notiz sind eigene Worte, nicht die der Quelle — sie gehört also nie ins Zitat. Hier steht, was stattdessen damit geschieht.
zotero-comments-ignore = Weglassen
zotero-comments-ignore-detail = Das Zitat bleibt das Zitat. Die Notiz bleibt in Zotero.
zotero-comments-text = Hinter das Zitat setzen
zotero-comments-text-detail = Ein Ausgangspunkt zum Schreiben. Bleibt sie stehen, wird sie gedruckt.
zotero-comments-comment = Als LaTeX-Kommentar stehen lassen
zotero-comments-comment-detail = Beim Schreiben sichtbar, nie gedruckt, beim Löschen weg.

## Kommunikation mit einem Dienst im Auftrag eines Plugins.

error-project-settings = Die Einstellungen dieses Projekts konnten nicht gelesen oder geschrieben werden.
error-keychain = Der Schlüsselbund des Systems war nicht erreichbar.
error-no-credential = Für diesen Dienst ist keine Anmeldung hinterlegt.
error-invalid-url = Diese Adresse war nicht lesbar.
error-http-client = Es konnte kein Netzwerk-Client erstellt werden.
error-http = Der Dienst war nicht erreichbar.
error-http-status = Der Dienst hat die Anfrage abgelehnt.

## Das Aufgaben-Tab.

workspace-tab-tasks = Aufgaben
tasks-no-provider = Es ist keine Aufgabenliste verbunden. Ein To-do-Plugin installieren und unter Einstellungen → Plugins anmelden.
tasks-not-linked = Diese Arbeit ist noch mit keiner Aufgabenliste verknüpft.
tasks-link = Liste wählen
tasks-refresh = Aktualisieren
tasks-empty = Nichts mehr zu tun.
tasks-add = Hinzufügen
tasks-add-placeholder = Was ist zu tun?
tasks-link-title = Welche Liste gehört zu dieser Arbeit?
tasks-link-placeholder = Filtern oder einen Namen für eine neue Liste eingeben
tasks-link-empty = Noch keine Listen.
tasks-link-new = „{ $name }" anlegen
workspace-no-project-open = Ein Projekt öffnen, um seine Aufgaben zu sehen.

## Das Todoist-Plugin.

todoist-name = Todoist
todoist-settings-title = Todoist
todoist-signed-in = Bei Todoist angemeldet.
todoist-signed-out = Nicht angemeldet.
todoist-sign-in = Anmelden
todoist-sign-in-failed = Dieses Token konnte nicht gespeichert werden.
todoist-token-refused = Das Token wurde gespeichert, aber die Anfrage schlug fehl: { $reason }
todoist-token-placeholder = Persönliches API-Token
todoist-token-where = Ein persönliches API-Token unter { $page } kopieren und hier einfügen. Es wird im Schlüsselbund des Systems abgelegt und von yaz nie wieder angezeigt.
todoist-forget = Token vergessen
todoist-forgotten = Auf diesem Rechner vergessen.
todoist-revoke-elsewhere = Vergessen ist kein Widerrufen. Dafür das Token in den Einstellungen von Todoist löschen.
todoist-command-add = Auswahl zu Todoist hinzufügen
todoist-command-add-description = Aus dem markierten Text eine Aufgabe auf der Liste dieser Arbeit machen.
todoist-notice-nothing-selected = Zuerst den Text markieren, aus dem eine Aufgabe werden soll.
todoist-notice-not-linked = Diese Arbeit zuerst im Aufgaben-Tab mit einer Todoist-Liste verknüpfen.
todoist-notice-added = Zu Todoist hinzugefügt.
todoist-notice-failed = Todoist hat diese Aufgabe nicht angenommen.

## Das Detail-Tab.

workspace-tab-details = Details
details-empty = Ein Zitat, eine Aufgabe oder einen Glossareintrag anklicken, um zu sehen, worum es sich handelt.
details-kind-citation = Zitat
details-kind-task = Aufgabe
details-citation-key = Schlüssel
details-citation-uses = Zitiert
details-citation-fix = Warum lässt sich das nicht auflösen?
details-task-due = Fällig
details-task-priority = Priorität
details-task-created = Erstellt
details-rename = Umbenennen
details-pick-date = Datum wählen
details-task-description = Beschreibung
details-task-description-empty = Noch nichts geschrieben
details-task-due-empty = Kein Datum
details-task-section = Abschnitt
details-task-section-none = Kein Abschnitt
details-task-priority-1 = Dringend
details-task-priority-2 = Hoch
details-task-priority-3 = Mittel
details-task-priority-4 = Normal
latex-packages-glossary-detail-kind = Glossareintrag
latex-packages-glossary-detail-key = Schlüssel
latex-packages-glossary-detail-meaning = Bedeutet
connections-tasks-sign-in-first = Zuerst unter Einstellungen → Verbindungen bei Todoist anmelden.
tasks-provider-papertool = Papertool
connections-tasks-link = Liste dieser Arbeit wählen
connections-tasks-relink = Liste dieser Arbeit wechseln
settings-installed-plugins = Installierte Plugins
plugins-installed-count = { $count } installiert. Jedes hat unten einen eigenen Abschnitt.
plugins-about = Über
plugins-version = Version
plugins-version-value = { $version }

## Die Befehlspalette.

palette-title = Befehl ausführen
palette-placeholder = Zum Filtern tippen
palette-empty = Nichts gefunden.
insert-table = Einfügen: Tabelle
insert-figure = Einfügen: Abbildung
insert-equation = Einfügen: Formel
insert-itemize = Einfügen: Aufzählung
insert-enumerate = Einfügen: nummerierte Liste
insert-section = Einfügen: Abschnitt
insert-subsection = Einfügen: Unterabschnitt
insert-quote = Einfügen: Blockzitat
insert-footnote = Einfügen: Fußnote

## Die Dateiliste als Dateiverwaltung

workspace-tab-files = Dateien
files-refresh = Aktualisieren
files-open = Öffnen
files-new-file = Neue Datei…
files-new-folder = Neuer Ordner…
files-rename = Umbenennen…
files-delete = Löschen
files-new-file-title = Name der neuen Datei
files-new-folder-title = Name des neuen Ordners
files-rename-title = Umbenennen in
files-delete-confirm = { $name } löschen?
files-delete-detail = Wandert in den Papierkorb und lässt sich von dort zurückholen.
files-deleted = { $name } liegt jetzt im Papierkorb.
files-upload = Dateien hochladen…
files-uploaded = Hochgeladen: { $count }
files-upload-too-large = { $name } wurde nicht hochgeladen: Die Datei ist größer als 50 MB.
files-upload-bad-name = { $name } wurde nicht hochgeladen: So kann eine Datei hier nicht heißen.
files-download-project = Projekt als ZIP herunterladen
files-packing = Das Projekt wird gepackt…
dialog-cancel = Abbrechen

## Ein Projekt anlegen

menu-file-new-project = Neues Projekt…
new-project-title = Neues Projekt
new-project-where-lede = Es entsteht ein Ordner dieses Namens mit einem Dokument, das sich sofort kompilieren lässt.
new-project-name = Projektname
new-project-name-placeholder = Masterarbeit
new-project-parent = Ablegen in
new-project-parent-placeholder = Ordner wählen
new-project-browse = Durchsuchen…
new-project-destination = Wird angelegt unter { $path }
new-project-what-lede = Um welche Art Dokument geht es? Das legt Klasse und Aufbau der Datei fest — beides lässt sich später ändern.
new-project-kind-article = Aufsatz
new-project-kind-article-detail = Ein Papier. Abschnitte, keine Kapitel.
new-project-kind-report = Bericht
new-project-kind-report-detail = Kapitel und Inhaltsverzeichnis. Das nehmen die meisten Abschlussarbeiten.
new-project-kind-book = Buch
new-project-kind-book-detail = Kapitel, mit Vor- und Nachspann und doppelseitigem Satz.
new-project-kind-beamer = Präsentation
new-project-kind-beamer-detail = Folien, mit beamer.
new-project-makes = Enthält main.tex, einen Ordner images und einen Ordner build.
new-project-numbered = Nummerierte Ordner
new-project-numbered-detail = 00_meta, 10_sections, 20_figures, 30_tables, 40_data, 50_literature, 60_style, 90_submission – in jedem Projekt gleich, oben liegt nur noch main.tex.
new-project-makes-numbered = Enthält eine main.tex, die die Teile zusammensetzt, die nummerierten Ordner und einen Ordner build.
new-project-back = Zurück
new-project-next = Weiter
new-project-create = Anlegen
new-project-created = { $name } steht bereit.

## Was das Dateisystem abgelehnt hat

error-fs-bad-name = Dieser Name lässt sich für Datei oder Ordner nicht verwenden.
error-fs-exists = Dort liegt bereits etwas dieses Namens.
error-fs-delete-root = Ein Projekt kann sich nicht selbst löschen.
error-project-unknown-kind = yaz kennt diese Art Dokument nicht.
error-project-unknown-layout = yaz kennt diese Ordnerstruktur nicht.

## AI writing plugin (ADR-0039)

ai-tab-title = KI-Schreiben
ai-no-document = Öffne ein Dokument, um seine KI-Sätze zu sehen.
ai-empty = Noch keine KI-Sätze in diesem Dokument. Ein unter Verbindungen → KI verbundener KI-Agent schreibt sie als \ai[…]{…}.
ai-all-done = Hier ist nichts mehr zu prüfen.
ai-progress = { $proofed } von { $total } geprüft
ai-filter-todo = Zu prüfen
ai-filter-edited = Von dir bearbeitet
ai-filter-proofed = Geprüft
ai-filter-all = Alle
ai-line = Zeile { $line }
ai-status-open = offen
ai-status-edited = von dir bearbeitet
ai-status-proofed = geprüft
ai-action-previous = ↑ Zurück
ai-action-next = ↓ Weiter
ai-action-show = In Zotero zeigen
ai-action-proof = Geprüft ✓
ai-action-reject = Verwerfen ✗
ai-detail-your-edit = Deine Änderungen an dem, was die KI schrieb
ai-detail-highlight = Markierung in { $source }, Seite { $page }
ai-detail-highlight-missing = Markierung { $key } ist (noch) nicht in der Bibliothek.
ai-detail-claim = Die Quelle sagt: { $claim }
ai-detail-use = { $use }
ai-detail-no-highlight = Keine Markierung belegt diesen Satz (ein Datensatz, eine Webseite oder eine Quelle ohne PDF). Bitte von Hand prüfen.
ai-action-go = Zum Satz
ai-search-placeholder = Sätze, Quellen, Passagen durchsuchen
ai-scope-label = Welche Sätze
ai-scope-paper = Ganzes Paper
ai-scope-file = Diese Datei
ai-filter-label = Filter
ai-filter-weak = Schwach belegt
ai-filter-missing = Ohne Markierung
ai-support-direct = belegt
ai-support-partial = teilweise belegt
ai-support-none = nicht belegt
ai-support-missing = ohne Markierung
ai-count-open = { $count } offen
ai-count-edited = { $count } bearbeitet
ai-count-weak = { $count } schwach belegt
ai-count-missing = { $count } ohne Markierung
ai-file-open = { $count } zu prüfen
ai-file-done = alles geprüft
ai-file-unknown = Offenes Dokument
ai-section-none = Vor dem ersten Abschnitt
ai-guide-title = Dein Schreibstil
ai-guide-explain = Die KI liest diesen Leitfaden und deine letzten Änderungen, bevor sie schreibt. Er bleibt auf diesem Computer und gilt für jedes Paper.
ai-guide-placeholder = Kurze Regeln, z. B. „Aktiv formulieren.“ oder „Nie ‚signifikant‘ ohne Zahl.“
ai-guide-proposed = Die KI schlägt diesen Leitfaden vor, aus der Art, wie du ihre Sätze bearbeitet hast:
ai-guide-accept = Diesen Leitfaden verwenden
ai-guide-dismiss = Verwerfen
ai-guide-learned = Gelernt aus { $decided } Entscheidungen: { $rewritten } Umformulierungen, { $rejected } verworfen.
ai-setting-commit = Eine Git-Version speichern, wenn ich einen Satz prüfe oder verwerfe
ai-command-next = Nächster zu prüfender KI-Satz
ai-command-next-description = Zum nächsten mit \ai markierten Satz springen, den du noch nicht geprüft hast.
ai-command-previous = Vorheriger zu prüfender KI-Satz
ai-command-previous-description = Zum vorherigen mit \ai markierten Satz springen, den du noch nicht geprüft hast.
ai-command-proof = Diesen KI-Satz als geprüft markieren
ai-command-proof-description = Du hast den Satz unter dem Cursor mit seiner Markierung abgeglichen: \ai wird zu \proofed, und eine Version wird gespeichert.
ai-command-reject = Diesen KI-Satz verwerfen
ai-command-reject-description = Den KI-Satz unter dem Cursor löschen und als verworfen merken.
ai-notice-all-proofed = Jeder KI-Satz in diesem Dokument ist geprüft.
ai-notice-no-mark-here = Der Cursor steht in keinem KI-Satz.
ai-notice-mark-moved = Dieser Satz hat sich geändert oder verschoben; die Ansicht wurde aktualisiert.
ai-notice-highlight-not-in-library = Markierung { $key } ist (noch) nicht in der Bibliothek.
ai-notice-no-repository = Geprüft, aber keine Version gespeichert: Dieses Projekt hat kein Git-Repository.
ai-notice-commit-failed = Geprüft, aber das Speichern der Version ist fehlgeschlagen: { $error }
ai-tool-insert-ai-text = Sätze in das offene Paper einfügen, gekennzeichnet als von KI geschrieben und noch nicht geprüft: yaz setzt sie in \ai[MARKIERUNGEN]{…}. Jede Einfügung muss die Zotero-Markierungen nennen, auf denen sie beruht. Zuerst writing_style aufrufen. Braucht die Schreiberlaubnis.
ai-tool-list-ai-marks = Jeden Satz im offenen Paper (Hauptdatei und alle eingebundenen Dateien) auflisten, der mit \ai oder \proofed markiert ist, mit Status (offen, von der Autorin oder dem Autor bearbeitet, geprüft), Markierungsschlüsseln, Datei, Zeile, Abschnitt und zitierten Schlüsseln.
ai-tool-writing-style = Wie diese Person schreibt: ihr Stil-Leitfaden und die letzten KI-Sätze, die sie umformuliert oder verworfen hat, aus all ihren Papern. Vor dem Schreiben lesen.
ai-tool-propose-style-guide = Einen neuen Stil-Leitfaden vorschlagen, abgeleitet aus writing_style. Die Person nimmt ihn in yaz an oder verwirft ihn; vorher gilt er nicht.
ai-notice-none-shown = Kein Satz passt zum Filter.
ai-notice-none-here = Diese Datei hat keine KI-Sätze.
ai-notice-wrapped = Ende der Liste erreicht; weiter am anderen Ende.
ai-none-in-file = Keine KI-Sätze in dieser Datei.
ai-finalise-ready = { $file }: alle { $count } KI-Sätze sind geprüft.
ai-finalise = Markierungen entfernen
ai-finalise-confirm = Die { $count } \proofed-Markierungen aus { $file } entfernen? yaz speichert eine Version mit und eine ohne; welche Sätze von der KI stammen, bleibt in deinem Journal.
ai-finalise-yes = Ja, entfernen
ai-finalise-no = Behalten
ai-notice-not-all-proofed = Noch nicht jeder KI-Satz in dieser Datei ist geprüft.
ai-notice-finalised = { $count } Markierungen aus { $file } entfernt. Der Text ist jetzt normaler Text.
ai-tool-list-finalised = Für Dateien des offenen Papers, deren geprüfte KI-Sätze zu normalem Text wurden: was die KI je Satz schrieb, was daraus wurde und ob der Autor es geändert hat. Nur lesend.

## Überarbeiten: vorgeschlagene Änderungen und Kommentare (ADR-0040)

workspace-tab-review = Überarbeiten
ribbon-review = Überarbeiten
review-suggesting = Änderungen vorschlagen
review-suggesting-on = Vorschlagsmodus: Was Sie tippen, wird als Vorschlag markiert
review-suggesting-off = Direkt bearbeiten
review-add-comment = Kommentar hinzufügen
review-comment-placeholder = Ihr Kommentar
review-comment-send = Kommentieren
review-reply = Antworten
review-resolve = Erledigt
review-accept = Annehmen
review-reject = Ablehnen
review-accept-all = Alle Änderungen annehmen
review-reject-all = Alle Änderungen ablehnen
review-anonymous = Jemand
review-kind-added = eingefügt
review-kind-deleted = gelöscht
review-kind-replaced = ersetzt
review-kind-highlight = kommentiert
review-kind-comment = kommentiert
review-not-latex = Überarbeiten funktioniert in LaTeX-Dateien.
review-empty = Keine Vorschläge oder Kommentare. Schalten Sie „Änderungen vorschlagen“ ein, um Änderungen vorzuschlagen, oder markieren Sie Text und fügen Sie einen Kommentar hinzu.
review-filter = Anzeigen
review-filter-all = Alle ({ $count })
review-filter-changes = Änderungen ({ $count })
review-filter-comments = Kommentare ({ $count })
review-name-title = Ihr Name für die Überarbeitung
review-name-placeholder = Vor- und Nachname

## Dokument-Reiter: woher ein Wert kommt, wenn er hier nicht geändert werden kann

meta-defined-in = Festgelegt in { $file }. Öffnen Sie diese Datei, um es zu ändern.
meta-from-macro = Kommt aus einem Makro in { $file }. Dort ändern.
meta-several-authors = Mehrere Autorinnen und Autoren, in { $file }. Dort ändern.
meta-from-settings = Kommt aus der Tabelle [document] in yaz.toml, die der Paper-Dienst aktuell hält.

# Notizen für den Agenten (ADR-0042)
format-note-for-agent = Für den Agenten
format-agent-short = Agent
format-comment-short = Kommentar
pdf-pick-cancel = Abbrechen
pdf-pick-not-found = Diese Stelle ist im Quelltext nicht zu finden. Neu kompilieren oder im Editor markieren.
review-section-colleagues = Kollegen
review-section-agent = Agent
agent-review-delivery = Notizen an den Agenten
agent-review-direct = Direkt
agent-review-collected = Gebündelt
agent-review-send = An den Agenten senden ({ $count })
agent-review-new = Neue Notiz
agent-review-not-connected = Kein Agent verbunden. Verbinden, dann Claude Code im Ordner des Papers starten.
agent-review-listening = Der Agent hört zu: Notizen kommen beim Senden in seiner Sitzung an.
agent-review-not-listening = Der Agent ist verbunden, hört aber nicht zu. Claude Code im Ordner des Papers so starten: MCP_PROTOCOL_NEGOTIATION=legacy claude --dangerously-load-development-channels server:yaz-notes — oder ihm sagen „arbeite die Notizen in yaz ab“.
agent-review-no-writing = Schreiben ist aus, daher kann der Agent noch nichts vorschlagen (Verbindungen → KI schreiben lassen).
agent-review-show-notes = Notizen
agent-review-show-done = Erledigte
agent-review-show-suggestions = Vorschläge ({ $count })
agent-review-show-ai = KI-Text zu prüfen ({ $count })
agent-review-show-proofed = Geprüft ({ $count })
agent-review-notes = Notizen
agent-review-no-notes = Noch keine Notizen. Text im Editor oder im PDF markieren und „Für den Agenten“ wählen.
agent-review-suggestions = Vorschläge des Agenten
agent-review-no-suggestions = Keine Vorschläge des Agenten in diesem Dokument.
agent-review-ai = KI-Sätze
agent-note-waiting = wartet
agent-note-sent = gesendet
agent-note-answered = beantwortet
agent-note-done = erledigt
agent-note-whole-paper = das ganze Paper
agent-note-answer = Agent
agent-note-finish = Erledigt
agent-note-reopen = Wieder öffnen
agent-note-remove = Entfernen
agent-note-title = Notiz für den Agenten zur Markierung
agent-note-title-general = Notiz für den Agenten zum Paper
agent-note-placeholder = Was soll der Agent tun? z. B. „Kürzer“, „Hier die Quelle zitieren“
agent-note-sent-message = An den Agenten gesendet.
agent-note-sent-unheard = Gesendet. Der Agent hört gerade nicht zu; er sieht die Notiz, wenn er nachschaut.
agent-note-kept = Notiz gespeichert. Mit den anderen unter Review → Agent senden.
agent-notes-sent = An den Agenten gesendet.
