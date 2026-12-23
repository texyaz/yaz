# 0044 — The history is read beside the text, in the text

- **Status:** Proposed
- **Date:** 2026-12-22
- **Supersedes:** —
- **Amends:** [0004 — One buffer](0004-editor-core-codemirror-single-buffer)

## Context

The History tab lists versions and, per changed file, a unified diff against
the last version. That answers "has anything changed since I last saved a
version". It does not answer what a history is usually opened for: _what did
this paragraph say on Monday_, and _what did yesterday's version change_. For
that the author had to read a diff in one pane and find the place in the text
in another.

Editors that keep a history for writers put it where the text is: the versions
in a column, the text as the selected version had it, the changes marked in
place.

Two earlier decisions bound how this can be built:

- **One buffer** ([ADR-0004](0004-editor-core-codemirror-single-buffer)). Whatever shows an old version
  must not become a second document the author can edit.
- **Whoever owns the folder writes it** (ADR-0035). In a shared session a page
  never writes a shared file.

## Decision

### 1. An overlay on the editor, not a state of the editor

While the history is open it lies over the editor pane. The editor stays
mounted underneath with its buffer untouched. The old version is read from the
history (`vcs_file_at`) and drawn as text with additions and removals marked,
by a line-then-word diff in the page. It is not loaded into CodeMirror: nothing
there can be typed into, so nothing there can be mistaken for the document.

### 2. Versions by day, one file at a time

The column lists versions grouped by day, all of them or only those that
changed the open file (`vcs_history_of`). Selecting a version shows what it
changed against the version before it, in the open file where it touched it
and otherwise in the first text file it did (`vcs_files_changed`). Selecting a
second version with Shift compares the two.

### 3. Going back is a button, per file or for the project

"Restore this file" puts one file back (`vcs_restore_file`) and leaves every
other file alone; it refuses when that file has changes no version holds.
"Restore whole project" is the existing restore. Neither records a version:
the author looks at the result and saves one, as before. The server writes the
file; in a shared session the change reaches the pages as any outside change
to the folder does.

### 4. Version names are hashes

Every command that takes a version passes it to git as an argument, so it is
checked to be a hash first. A name that could be read as an option or a path
is refused before git sees it.

## Consequences

- The History tab keeps what belongs to "now": unsaved changes, the form for a
  new version. Its version list links here.
- The diff is computed in the page for one file at a time, which bounds it; a
  file that is not text or is larger than 2 MB is not shown.
- A merge commit is compared with the version listed after it, which is one of
  its parents and not necessarily the first. For a paper's history, which is
  nearly always a line, that is the right answer; for a merge it is an
  approximation the list makes visible.
