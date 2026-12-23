# 0043 — A file whose AI sentences are all proofed loses its marks

- **Status:** Proposed
- **Date:** 2026-12-22
- **Supersedes:** —
- **Amends:** [0037 — White-box AI writing](0037-white-box-ai-writing),
  [0039 — Proofing in the AI writing tab](0039-proofing-in-the-ai-writing-tab)

## Context

[ADR-0037](0037-white-box-ai-writing) put the evidence for an AI sentence in
the source: `\ai[KEY]{…}` until a human checked it, `\proofed[KEY]{…}` after.
That is right while a text is being checked. It is wrong for a text that is
through: a section in which every sentence is wrapped in `\proofed[…]{…}` is
hard to read and hard to edit, and it is not what an author wants to keep, hand
to a co-author or submit. The first paper written this way showed it at once.

The marks have two jobs, and only one of them needs the source:

- **Checking** — which sentences are still open, and which highlight each
  rests on. This needs the mark where the sentence is.
- **The record** — that a sentence began as an AI's, what the AI wrote, and
  what the author made of it. This needs to be kept, not to be in the way.

## Decision

### 1. Finalising is per file, by the author, when nothing is open

When every mark in a file is `\proofed`, the AI writing tab offers to remove
them. The author confirms. Nothing does this by itself, and nothing does it
to a file that still has an `\ai` sentence: a half-checked file keeps every
mark, so that what is checked and what is not stay distinguishable.

An agent cannot finalise. The MCP layer still refuses any argument containing
`\proofed` ([ADR-0038](0038-an-agent-writes-only-marked-text)), and there is
no tool for this.

### 2. The record moves to the history and the journal

Finalising a file does three things, in this order:

1. records a version with the marks still in ("Proofed: … (with marks)");
2. appends a `finalised` entry per sentence to the plugin's journal: the file,
   the highlight keys, what the AI wrote, the sentence as it stands, and
   whether the author changed it;
3. replaces each `\proofed[…]{body}` by `body` and records a second version
   ("Finalised: … (marks removed)").

The diff between the two versions is exactly the marks. Which sentences were
AI is answerable from the repository for as long as it exists, and from the
journal on the author's machine.

### 3. The agent can read what became of its sentences

A read-only tool, `list_finalised`, gives the agent the `finalised` entries of
the open paper. After a file is plain text the agent has no marks to learn
from; this is where it sees which of its sentences stood and which were
rewritten, next to `writing_style`.

### 4. The tab lists the open file first

"This file" is the default scope, and the count ("7 of 12 checked") is over
the chosen scope. The tab does not repeat a sentence's text: selecting a row
selects the sentence in the source, and the tab shows the highlight it rests
on and what can be done with it.

## Consequences

- A finished file is ordinary LaTeX. `aimarks.sty` is still loaded while any
  file has marks; a paper with none left can drop it.
- The source alone no longer proves that a sentence was checked. Somebody who
  needs that proof reads the history. A project without a repository has only
  the journal, and the tab says so when it cannot record a version.
- A sentence added by an agent after a file was finalised is `\ai` again, and
  the file is not finalisable until it is proofed: the cycle repeats.
- Declaring AI use to a journal is the author's statement, as before; the
  history is what backs it.
