# 0037 — AI-written sentences carry their evidence, and only a human proofs them

- **Status:** Proposed
- **Date:** 2026-11-23 (amended 2026-12-01: highlight format, reader
  fallback, §4 built)
- **Supersedes:** none
- **Amends:** [0008 — Zotero integration](0008-zotero-integration) (reads
  annotations by key; still read-only)

## Context

AI now helps write papers: it drafts sentences from sources, or picks the
passage in a source that backs a sentence somebody else wrote. Both are fine
only as a **white box**. A reader of the draft — first the author, later a
co-author or a supervisor — has to be able to see which sentences an AI touched,
jump from such a sentence to the exact passage in the PDF it rests on, and see
whether a human has checked that the passage really says what the sentence
claims.

Three facts shape the answer:

- **The evidence already lives in Zotero.** Tools outside yaz (the source-check
  scripts, and the paper tool's `zotero_evidence`) create real highlight
  annotations through the Zotero Web API. Zotero syncs them like any
  annotation, so yaz's copied `zotero.sqlite` has them. Their format:
  - colour purple `#a28ae5`;
  - exactly one status tag — `ai` (AI-written, unchecked), `proofed` (checked
    by a human) or `own` (the author's own text) — plus `paper/<paper folder>`;
  - the comment is the **claim** on line one (what the source says, standalone,
    so it is reusable in the next paper), then
    `<SHORT>: <direct|partial|none> — <what it is used for in this paper>`.
    How well the source backs the sentence is in that second line, not in a tag:
    the paper tag already names the paper, and one status tag keeps Zotero's tag
    list readable.
- **Zotero can open a PDF at an annotation.**
  `zotero://open-pdf/library/items/<attachment>?page=<n>&annotation=<key>`
  (groups: `zotero://open-pdf/groups/<id>/items/…`). It needs the attachment
  key and the page, which only the library knows; the annotation key alone is
  not a link.
- **The `.tex` is the only thing every collaborator shares.** A side file that
  maps sentences to highlights goes stale on the first edit and is invisible in
  review. The mark has to be in the sentence.

And one constraint we do not want to soften: **journals must never see any of
it.** The marks are a working state, not part of the paper.

## Decision

### 1. Two macros in the source

```latex
\ai[ANNKEY]{Sentence an AI wrote or found evidence for \cite{key}.}
\proofed[ANNKEY]{Sentence a human has checked against the highlight \cite{key}.}
```

- `ANNKEY` is the Zotero annotation key of the highlight that backs the
  sentence; a comma-separated list when several sources do.
- `\ai` means _written by an AI, not yet checked by a human_. A sentence the
  author wrote stays unmarked, even when an AI later found the passage that
  backs it: the mark is about who wrote the claim, and the author's own text
  needs no proofing step.
- **An AI may write `\ai`, never `\proofed`.** Only the human turns one into the
  other. Git records who did; a `commit-msg` hook in the paper repository
  rejects a commit that adds `\proofed` and carries an AI co-author trailer.
- The macros come from a small package, `aimarks.sty`: in `draft` (the default)
  `\ai` prints in purple and `\proofed` prints normally; with `final` both print
  their text only. Both are robust, so a mark inside a `\caption` works.

### 2. yaz resolves the key and opens Zotero there

The existing "Show citation in Zotero" command (`Mod+Shift+O`) becomes "as
precise as the text allows":

- Cursor inside `\ai[…]{…}` / `\proofed[…]{…}` (anywhere in the sentence or the
  keys) → open the PDF at the highlight. With several keys: the key under the
  cursor, else the highlight whose source is the `\cite` under the cursor, else
  the first key that resolves.
- Elsewhere in a `\cite` → select the item, as before.
- A key the library copy does not have (yet) → say so, and fall back to the
  cited source.

The plugin passes **annotation keys, never a URL** (ADR-0006). `yaz-zotero`
looks the key up in the copy — annotation → attachment key, page from
`position.pageIndex`, library and group id, citation key of the parent item —
validates both keys as eight characters of Zotero's alphabet, and builds the
`zotero://open-pdf` link itself. Public API: `zotero.revealAnnotation(keys,
citationKey?)`.

yaz stays read-only toward Zotero. Creating annotations is the other tool's job.

**A PDF that is not on this machine.** A paper's group PDFs may be kept by a
server-side tool rather than in Zotero storage: the attachment entry and its
annotations sync, the file does not, and `zotero://open-pdf` opens nothing. For
that case the project's `yaz.toml` can name a reader, written by that tool:

```toml
[plugins."com.yaz.zotero"]
reader = "https://host/p/paper/literatur/lesen?datei={attachment}&name={filename}&annotation={annotation}"
```

yaz uses it only for a **group** annotation whose file is missing from
`<data dir>/storage/<attachment>/`; the personal library and any file that is
present keep opening in Zotero. The template comes from the window's open
project's `yaz.toml` (read under the same check as any project file), never as
a URL from a plugin, and `yaz-zotero` fills in validated keys and a
percent-encoded file name (`{attachment}`, `{annotation}`, `{filename}`,
`{page}`, `{group}`) and refuses anything but an `https://` template (or
`http://` to this machine) — so a project file can point the browser at a page
and nothing else (ADR-0006). It sits in the plugin's table because yaz
rewrites `yaz.toml` on save and keeps only the keys it knows plus that table.

**Through the web server** (ADR-0030) the machine that would open the link is
the server, where it would show Zotero to nobody. There the command returns the
link instead and the page opens it in the person's browser: a `zotero://` link
in their own Zotero, a reader link in a new tab. A group highlight goes to the
reader whenever the project names one, because the server's storage says
nothing about what the person has locally, and the reader is the one place
every co-author can open it. The page opens only `zotero://` and `https://`
links (or `http://` to the same machine), a second fence behind the Rust side's
validation. The switch is set by `yaz-web` at start-up, not by a command.

### 3. Submission strips everything

`scripts/submission.py` in the paper writes `build/submission/`: every
`\proofed[…]{text}` becomes `text`, `\usepackage{aimarks}` is removed, and the
script **refuses while any `\ai` is left**, listing each one with its line.
After stripping it checks that no mark survived. yaz can offer this later as an
export; the script is the reference behaviour.

### 4. The proofing tab

The **AI writing** tab of the in-tree plugin `com.yaz.ai` lists every `\ai`
and `\proofed` in the **whole paper** — the entry document and every file it
reaches through `\input` / `\include` — grouped by file and section. Each row
shows the sentence, its line, the cited keys, its status (open, edited by the
author, proofed) and how well its highlights back it (the weakest of them, read
from each comment's second line). Filters: _to check_, _edited_, _weak
support_ (partial or none), _no highlight_, _proofed_, _all_; a search over
sentences, sources, passages and comments; and "this file" versus "whole paper".
Opening a row shows the highlighted passage, the claim and the use line, and the
author's edits as a word diff.

Its write actions turn `\ai[K]{…}` into `\proofed[K]{…}` (or delete a rejected
sentence) as an ordinary editor edit, so they are undoable and show in the diff
like any other. A mark in a file that is not in the editor is opened first,
through the public `workspace.openFile`, and then edited in the buffer — never
written to disk behind the editor's back (ADR-0004). The editor buffer is read
in place of the file it holds, so unsaved changes count.

It is a full tab in yaz, not a thin one, because yaz is also used alone: an
author without any other tool needs one place that lists what is still
unchecked. A team page in a separate tool (for co-authors who do not use yaz)
may show the same marks; both read the same `.tex` and the same highlights, so
neither has state the other lacks.

## Consequences

- From any marked sentence, one keystroke opens the passage it rests on. That
  is the white box: the claim and its evidence are one jump apart.
- What an AI did is visible in the draft PDF (purple) and in the source, and
  "checked by a human" is a fact in git history rather than a promise.
- The `.tex` gets noisier: a sentence is wrapped in a macro with an opaque key.
  We accept that for the working draft; the submission copy has none of it.
- The jump needs the annotation in yaz's library copy. A highlight created a
  minute ago is not there until the copy is refreshed, and the message says so.
- A sentence that spans an environment boundary (a figure, a table row) cannot
  be wrapped whole; the mark goes on the caption text or the table cell.
- The `commit-msg` hook is local (hooks are not cloned); each collaborator has
  to enable it once (`git config core.hooksPath scripts/hooks`). It catches the
  honest mistake, not a determined one.

## Alternatives considered

- **A side file mapping sentences to annotations** (the first prototype:
  `source-check/annotations.json` + a Markdown checklist). Lost because it goes
  stale on the first edit to the sentence, and because nothing in the `.tex`
  tells a co-author that a sentence was AI-assisted.
- **The key in `\cite`'s optional argument** (`\cite[ANNKEY]{key}`). That
  argument already means "page" or "postnote" and is printed; overloading it
  would put annotation keys into the journal PDF.
- **LaTeX comments** (`% ai: ANNKEY` after the sentence). Invisible in the PDF,
  so the draft would not show what is unchecked, and a comment is not tied to
  the sentence it follows once the paragraph is re-flowed.
- **yaz writes the annotations itself.** Would make yaz a writer of the Zotero
  database, which ADR-0008 and the plugin roadmap rule out.
- **Colour only, no `\proofed`.** Deleting the `\ai` wrapper after checking
  would lose the link to the evidence exactly when it has been confirmed; a
  reviewer could no longer jump to it.

## Open questions

For Markus:

1. Should `\proofed` stay invisible in draft PDFs, or get a subtle mark (e.g. a
   thin margin line) so checked and unmarked human text differ?
2. ~~Should `\ai` also mark human-written sentences whose evidence an AI
   chose?~~ Decided 2026-11-23: no. Only AI-written sentences are marked.

For the colleague (yaz maintainer):

3. Is extending "Show citation in Zotero" the right home, or should the jump be
   its own command next to it?
4. Should `aimarks.sty` ship with yaz (e.g. via the latex-packages plugin, which
   would also teach the preview to render `\ai` / `\proofed`), or stay in each
   paper?
5. ~~The tab in §4: core generated tab, or part of the zotero plugin?~~
   Decided 2026-12-01: the AI writing plugin's tab (`com.yaz.ai`), project-wide.
