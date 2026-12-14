# 0040 — A review lives in the source, as the `changes` package writes it

- **Status:** Proposed
- **Date:** 2026-12-14
- **Supersedes:** —
- **Amends:** [0004 — Editor core](0004-editor-core-codemirror-single-buffer),
  [0023 — The LaTeX vocabulary boundary](0023-latex-vocabulary-boundary)

## Context

Several people write one paper ([ADR-0035](0035-whoever-owns-the-folder-hosts-the-session)),
and live co-editing does not cover review: a second reader wants to propose a
change without making it, ask a question about a sentence, and leave the
decision to someone else. Overleaf calls this track changes and comments; Word
calls it the same.

Three things make it hard:

- **Where a review is kept.** Overleaf keeps it beside the text, in its own
  database, anchored to positions. yaz has no database: the project is a
  folder that Git, the TeX engine and other programs also write
  ([ADR-0035](0035-whoever-owns-the-folder-hosts-the-session)). An anchor
  kept outside the text breaks when somebody edits the text outside yaz.
- **Co-authors without yaz.** A co-author who edits the `.tex` in another
  editor, or only reads the PDF, should still see the review.
- **The keystroke path.** Suggesting means rewriting every keystroke before it
  reaches the document, and ADR-0015 allows no IPC there.

## Decision

**A review is LaTeX in the source, in the `changes` package's commands, and
yaz is an editor for them.**

- A suggestion is `\added[id=MB]{…}`, `\deleted[id=MB]{…}` or
  `\replaced[id=MB]{new}{old}`. A comment is
  `\highlight[id=MB,comment={…}]{words}` on the words it is about, or
  `\comment[id=MB]{…}` on its own. A `\comment` directly after another
  comment, with only white space between, is a reply to it.
- `id` is the reviewer's initials. `\definechangesauthor[name={…}]{MB}` in the
  preamble says who that is, and yaz adds it, with `\usepackage{changes}`, the
  first time someone suggests or comments.
- The reviewer is the signed-in person on a web server
  ([ADR-0033](0033-the-web-server-can-ask-who-is-there)), or a name asked for
  once and remembered on a desktop.
- **Suggesting is a mode.** While it is on, a transaction filter rewrites
  typing: an insertion becomes `\added`, a deletion `\deleted`, typing over a
  selection `\replaced`. Typing beside one's own suggestion grows it, and
  Backspace through struck text walks over it. Undo, remote edits and edits
  that are not typing (formatting, accepting) pass untouched. The filter is
  pure and in the page.
- **Anyone may accept or reject anyone's suggestion**, and resolve any
  comment. Accepting `\added{x}` leaves `x`; rejecting it leaves nothing. The
  reverse holds for `\deleted`. A resolved comment leaves its words and loses
  its replies. Each is one edit, one step of undo, and in a session it reaches
  the others like any edit.
- The marks are drawn in both views, in the author's colour (the presence
  colours of ADR-0035). In the rich view the markup is hidden and atomic, so
  the caret steps over it. A card at the caret shows who suggested or said
  what, with Accept, Reject, Reply and Resolve. A **Review** tab lists every
  suggestion and comment in the buffer, filters them, and accepts or rejects
  all.
- This is core editor behaviour, not vocabulary. ADR-0023 keeps what a
  package _defines_ out of the preview's vocabulary. The review marks are not
  a package's look being imitated. They are yaz's own review format, which
  happens to be written so that a package can typeset it.

## Consequences

- A co-author without yaz compiles the paper and sees the review in the PDF,
  or edits the marks by hand. Git diffs and blames it with the text. A review
  survives any editor.
- **A review is in the paper until it is finished.** `\usepackage[final]{changes}`
  hides it in the PDF, and the marks stay in the source until somebody accepts
  or rejects them. A journal submission wants them gone, which is what
  "Accept all" is for.
- Comments carry no time stamp and no resolved state, because the package has
  neither. Resolving deletes; Git remembers.
- A comment's text is escaped so that it compiles (`%`, `&`, `{` and the
  rest). A comment is one line.
- Suggestions are tracked for typing, Backspace, Delete and paste. Edits made
  by Vim's normal-mode commands, by an agent through MCP, or by another
  program are not suggestions. They are edits.
- An edit that would cut through markup (half of `\added[id=MB]{`) is refused,
  and the caret moves to the edge of the mark instead.
- Only the buffer is listed. In a project that is not edited joined
  ([ADR-0020](0020-stitched-multi-file-editing)), the review tab shows the
  file that is open.

## Alternatives considered

- **A side file (`.yaz/review.json`) anchored to the text, as Overleaf does.**
  The source stays clean, but co-authors without yaz see nothing. An anchor
  moves wrongly as soon as somebody edits outside yaz, and a session would
  need a second shared document for it.
- **yaz's own commands (`\yazsuggest`).** They give full control over the
  format, including time stamps and threads. But they compile nowhere without
  a package yaz would have to ship and maintain, and nobody else's editor
  knows them.
- **Only the author may accept.** This was considered and declined: a review
  between co-authors is a conversation, not a permission system, and ADR-0033
  already says the server does not decide what people may do.
