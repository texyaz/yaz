# 0042 — Notes for the agent live beside the paper, and the agent answers with suggestions

- **Status:** Proposed
- **Date:** 2026-12-18
- **Supersedes:** —
- **Amends:** [0038 — An agent writes only marked text](0038-an-agent-writes-only-marked-text),
  [0040 — A review lives in the source](0040-a-review-lives-in-the-source)

## Context

Working with Claude on an artefact is reading, marking a passage, writing
"shorter", "cite the source here", "this table needs a total", and letting it
work through the marks — one by one as they are written, or all at once when
the reading is done. Afterwards one sees what it changed, and keeps or drops
each change.

yaz had the pieces but not the loop. An agent connected over MCP
([ADR-0038](0038-an-agent-writes-only-marked-text)) can read the paper and
insert `\ai` text at the cursor, but it cannot be told _where_ and _what_
except by typing into a terminal. The review
([ADR-0040](0040-a-review-lives-in-the-source)) has comments anchored to words
and suggestions to accept, but it is the review between colleagues: what is
said there is in the source, in the PDF, and in Git.

Notes to an agent are not that. "Make this shorter" is an instruction, not a
remark a co-author should find in the paper, and most of them are answered and
gone within minutes. They also have to be writable where the reading happens,
which for a paper is often the PDF.

Two constraints from earlier decisions stay:

- **Only a human proofs** ([ADR-0037](0037-white-box-ai-writing)). Text an
  agent wrote must stay recognisable as AI text until somebody checked it.
- **The window gives the permissions** ([ADR-0038](0038-an-agent-writes-only-marked-text)).
  Nothing here may let an agent write while writing is switched off.

## Decision

### 1. Notes are kept beside the paper, not in it

A note for the agent is kept in `.yaz/agent-notes.json` in the project, listed
in `.git/info/exclude` so it is never committed. It is anchored the way a web
annotation is: the file, the **exact source text** it is about, up to 32
characters either side of it, and the line it was on. It is found again by its
text, nearest the remembered line, so editing around it does not lose it; if
the text itself is gone the note stays, marked as having lost its place.

A note can also be about nothing in particular ("check the whole discussion
for repetitions").

### 2. Written where one reads

- In the editor: select, and press **For the agent** on the formatting bar.
- In the PDF: the pages get a text layer, so text can be selected as in any
  PDF reader. A bar at the selection offers **For the agent** and **Comment**
  (the colleagues' comment of ADR-0040). The selection is taken back to the
  source with SyncTeX and the word matching of the word-level jump: its first
  and last words are found in the source, and the source between them is the
  note's text.
- In the **Agent** part of the Review tab, without a place.

### 3. Delivered one by one or together — a switch at the top

The Agent review has a switch: **Directly** or **Collected**. Directly, a note
goes to the agent as soon as it is written. Collected, notes wait until
**Send to the agent** sends all waiting notes as one task.

"Goes to the agent" means: yaz's MCP server puts it in an outbox, and
`yaz-channel` — a small program written into the paper's `.mcp.json` beside
the MCP server's entry — hands it to the Claude Code session running in the
paper's folder as a **channel** message. A channel is Claude Code's way of
letting a program speak into an open session; it is a research preview and is
loaded with a start flag, which the Connections tab shows. An agent without
channels still sees every note with `list_agent_notes` when told to look.

### 4. The agent answers with suggestions, as a colleague would

Three core MCP tools:

| Tool               | Writes | What it does                                                                     |
| ------------------ | ------ | -------------------------------------------------------------------------------- |
| `list_agent_notes` | no     | The notes sent and not done: place, quoted text, line, the request               |
| `suggest_change`   | yes    | Replace an exact passage, as `\replaced[id=AGENT]{new}{old}` (or added, deleted) |
| `answer_note`      | no     | Say what was done or why not, and mark the note done                             |

`suggest_change` goes through the editor's buffer like every agent edit, is
refused while writing is switched off, and is refused if it carries
`\proofed`. The reviewer `AGENT` is declared as "AI agent" the first time.

This amends ADR-0040's line that edits by an agent are edits and not
suggestions: an agent answering a note suggests.

### 5. Accepting an agent's suggestion keeps it AI text

Accepting `\replaced[id=AGENT]{new}{old}` leaves `\ai[]{new}`, not `new`: the
author agreed with the change, which is not the same as checking it, and the
sentence then appears in **AI writing** to be proofed (ADR-0037). Rejecting
works as for any suggestion. Deletions leave nothing to mark.

### 6. The Agent review

Once an agent is connected, or there are notes, the Review tab has two parts:
**Colleagues** (ADR-0040, without the agent's suggestions) and **Agent**. The
Agent part shows the switch, the notes with their state (waiting, sent,
answered, done) and the agent's answer, the agent's suggestions to accept or
reject one by one or all, and the AI-writing marks with the same show and hide
choices as the AI writing tab.

## Consequences

- Notes never reach the PDF, a co-author's checkout or the paper's history. On a
  shared web server ([ADR-0033](0033-the-web-server-can-ask-who-is-there))
  everyone on that server sees them, as they see everything else there.
- A note whose text was rewritten by somebody else loses its place; it is not
  silently moved to a guess.
- The agent's suggestions _are_ in the source until accepted or rejected, like
  any suggestion, so a co-author compiling in between sees them in the PDF.
- Direct delivery depends on a research-preview feature of one agent. Without
  it the loop still works, one prompt slower: "work through the notes".
- `yaz-channel` is a second, tiny executable shipped beside yaz.
- The PDF pane gains a text layer, which costs a text extraction per page when
  a page is drawn.

## Alternatives considered

- **Notes as `\comment[id=AGENT]` in the source.** One mechanism instead of two,
  but colleagues and the PDF see every instruction to the agent, and Git keeps
  them. That is what the user explicitly did not want.
- **The agent edits directly, marked `\ai`.** Faster, and it is what
  `insert_ai_text` already does for new text. But a change to an existing
  sentence then cannot be undone by anyone but the editor's undo, and the old
  wording is gone from view. A suggestion shows both until somebody decides.
- **yaz starts the agent itself (`claude -p` per note).** No start flag and no
  open terminal, but each note becomes a fresh run without the conversation so
  far, the agent has to be installed where yaz runs (not the case in a
  sandboxed server), and yaz would hold the user's agent login.
- **Only pulling (`list_agent_notes`).** Works everywhere, but there is no
  "directly": nothing happens until the user turns to the terminal.
