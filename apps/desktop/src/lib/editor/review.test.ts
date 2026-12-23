import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import {
  acceptEdit,
  allEdits,
  authorId,
  authorsIn,
  commentEdit,
  escapeNote,
  itemAt,
  readable,
  rejectEdit,
  replyEdit,
  requireAuthor,
  resolveEdits,
  review,
  reviewItems,
  commentNear,
  threads,
  unescapeNote,
} from "./review";
import type { ReviewEdit } from "./review";

const me = { id: "MB", name: "Markus Boden" };

function apply(text: string, edits: ReviewEdit[]): string {
  let out = text;
  for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
    out = out.slice(0, edit.from) + edit.insert + out.slice(edit.to);
  }
  return out;
}

describe("reading review marks", () => {
  it("finds every kind with its author and note", () => {
    const text =
      "A \\added[id=MB]{new} B \\deleted[id=JH]{old} C \\replaced[id=MB]{x}{y} " +
      "\\highlight[id=JH,comment={Why, though?}]{words}\\comment[id=MB]{Because.}";
    const items = reviewItems(text);
    expect(items.map((i) => [i.kind, i.author, i.note])).toEqual([
      ["added", "MB", null],
      ["deleted", "JH", null],
      ["replaced", "MB", null],
      ["highlight", "JH", "Why, though?"],
      ["comment", "MB", "Because."],
    ]);
    const replaced = items[2]!;
    expect(text.slice(replaced.argFrom, replaced.argTo)).toBe("x");
    expect(text.slice(replaced.oldFrom!, replaced.oldTo!)).toBe("y");
    expect(text.slice(replaced.from, replaced.to)).toBe(
      "\\replaced[id=MB]{x}{y}",
    );
  });

  it("groups a comment directly after another as its reply", () => {
    const text =
      "\\highlight[id=JH,comment={Q}]{w} \\comment[id=MB]{A}\n\nlater \\comment[id=JH]{other}";
    const found = threads(text, reviewItems(text));
    expect(found).toHaveLength(2);
    expect(found[0]!.replies.map((r) => r.note)).toEqual(["A"]);
    expect(found[1]!.root.note).toBe("other");
  });

  it("reads author names from the preamble", () => {
    const text =
      "\\definechangesauthor[name={Jan Heyer}, color=blue]{JH}\n\\definechangesauthor{X}";
    expect([...authorsIn(text)]).toEqual([
      ["JH", "Jan Heyer"],
      ["X", "X"],
    ]);
  });

  it("finds the innermost mark at a position", () => {
    const text = "\\highlight[comment={c}]{a \\added{b} c}";
    const items = reviewItems(text);
    expect(itemAt(items, text.indexOf("b"))?.kind).toBe("added");
    expect(itemAt(items, 1)?.kind).toBe("highlight");
  });
});

describe("listing", () => {
  it("shows nested suggestions as their outcome", () => {
    expect(
      readable(
        "The \\replaced[id=JH]{slow}{quick} fox\\deleted{ly} \\added{now}\\comment{x}",
      ),
    ).toBe("The slow fox now");
  });
});

describe("accepting and rejecting", () => {
  const text = "\\added{a}|\\deleted{b}|\\replaced{c}{d}";
  const items = reviewItems(text);

  it("accepts each kind", () => {
    expect(items.map((i) => apply(text, [acceptEdit(text, i)]))).toEqual([
      "a|\\deleted{b}|\\replaced{c}{d}",
      "\\added{a}||\\replaced{c}{d}",
      "\\added{a}|\\deleted{b}|c",
    ]);
  });

  it("rejects each kind", () => {
    expect(items.map((i) => apply(text, [rejectEdit(text, i)]))).toEqual([
      "|\\deleted{b}|\\replaced{c}{d}",
      "\\added{a}|b|\\replaced{c}{d}",
      "\\added{a}|\\deleted{b}|d",
    ]);
  });

  it("accepts or rejects all at once", () => {
    expect(apply(text, allEdits(text, items, true))).toBe("a||c");
    expect(apply(text, allEdits(text, items, false))).toBe("|b|d");
  });

  it("resolves a thread, keeping the words", () => {
    const t2 = "x \\highlight[comment={q}]{w}\\comment{r} y";
    const thread = threads(t2, reviewItems(t2))[0]!;
    expect(apply(t2, resolveEdits(t2, thread))).toBe("x w y");
  });
});

describe("writing comments", () => {
  it("wraps a selection or stands alone", () => {
    const text = "one two";
    expect(apply(text, [commentEdit(text, 4, 7, "50% sure", me)])).toBe(
      "one \\highlight[id=MB,comment={50\\% sure}]{two}",
    );
    expect(apply(text, [commentEdit(text, 3, 3, "hm", me)])).toBe(
      "one\\comment[id=MB]{hm} two",
    );
  });

  it("replies after the last reply", () => {
    const text = "\\highlight[comment={q}]{w}\\comment{a}.";
    const thread = threads(text, reviewItems(text))[0]!;
    expect(apply(text, [replyEdit(thread, "ok", me)])).toBe(
      "\\highlight[comment={q}]{w}\\comment{a}\\comment[id=MB]{ok}.",
    );
  });

  it("escapes and unescapes what LaTeX would read", () => {
    const note = "a {b} 100% #1 & $x_1$ ~ ^ \\";
    expect(unescapeNote(escapeNote(note))).toBe(note);
  });

  it("makes ids and defines the author once", () => {
    expect(authorId("Markus Friedrich Boden")).toBe("MB");
    expect(authorId("jan")).toBe("J");
    const doc =
      "\\documentclass{article}\n\\usepackage{changes}\n\\begin{document}\n";
    const edit = requireAuthor(doc, me)!;
    const next = apply(doc, [edit]);
    expect(next).toContain(
      "\\usepackage{changes}\n\\definechangesauthor[name={Markus Boden}]{MB}\n\\begin",
    );
    expect(requireAuthor(next, me)).toBeNull();
    expect(requireAuthor("no preamble", me)).toBeNull();
  });
});

describe("suggesting while typing", () => {
  function editor(doc: string, at: number, suggesting = true) {
    return EditorState.create({
      doc,
      selection: EditorSelection.cursor(at),
      extensions: [review({ suggesting, author: me })],
    });
  }
  function type(state: EditorState, text: string): EditorState {
    const pos = state.selection.main.head;
    return state.update({
      changes: { from: pos, insert: text },
      selection: EditorSelection.cursor(pos + text.length),
      userEvent: "input.type",
    }).state;
  }
  function backspace(state: EditorState): EditorState {
    const pos = state.selection.main.head;
    return state.update({
      changes: { from: pos - 1, to: pos },
      selection: EditorSelection.cursor(pos - 1),
      userEvent: "delete.backward",
    }).state;
  }

  it("wraps typing in \\added and grows it", () => {
    let state = editor("Hello world", 5);
    state = type(state, " big");
    state = type(state, "!");
    expect(state.doc.toString()).toBe("Hello\\added[id=MB]{ big!} world");
  });

  it("leaves typing alone when suggesting is off", () => {
    const state = type(editor("ab", 1, false), "x");
    expect(state.doc.toString()).toBe("axb");
  });

  it("strikes deleted letters and walks backwards through them", () => {
    let state = editor("Hello world", 11);
    state = backspace(state);
    state = backspace(state);
    expect(state.doc.toString()).toBe("Hello wor\\deleted[id=MB]{ld}");
    expect(state.selection.main.head).toBe(9);
  });

  it("takes back one's own insertion letter by letter", () => {
    let state = editor("ab", 1);
    state = type(state, "xy");
    state = backspace(state);
    expect(state.doc.toString()).toBe("a\\added[id=MB]{x}b");
    state = backspace(state);
    expect(state.doc.toString()).toBe("ab");
  });

  it("turns typing over a selection into \\replaced", () => {
    let state = EditorState.create({
      doc: "one two",
      selection: EditorSelection.range(4, 7),
      extensions: [review({ suggesting: true, author: me })],
    });
    state = state.update({
      changes: { from: 4, to: 7, insert: "2" },
      selection: EditorSelection.cursor(5),
      userEvent: "input.type",
    }).state;
    expect(state.doc.toString()).toBe("one \\replaced[id=MB]{2}{two}");
    state = type(state, "!");
    expect(state.doc.toString()).toBe("one \\replaced[id=MB]{2!}{two}");
  });

  it("does not track accepting", () => {
    const state = editor("\\added{a}", 0);
    const items = reviewItems(state.doc.toString());
    const next = state.update({
      changes: acceptEdit(state.doc.toString(), items[0]!),
      userEvent: "input.format.review",
    }).state;
    expect(next.doc.toString()).toBe("a");
  });

  it("never cuts through markup", () => {
    const doc = "a \\deleted[id=JH]{dog}. b";
    const close = doc.indexOf("}");
    let state = EditorState.create({
      doc,
      selection: EditorSelection.range(close, close + 1),
      extensions: [review({ suggesting: true, author: me })],
    });
    state = state.update({
      changes: { from: close, to: close + 1, insert: "slow" },
      userEvent: "input.type",
    }).state;
    expect(state.doc.toString()).toBe(doc);
  });

  it("puts typing inside an opening before the mark", () => {
    const doc = "x \\added[id=JH]{cat} y";
    let state = editor(doc, doc.indexOf("["));
    state = type(state, "Now ");
    expect(state.doc.toString()).toBe(
      "x \\added[id=MB]{Now }\\added[id=JH]{cat} y",
    );
  });

  it("reads a paper's \\kommentar{Name}{text} as that person's comment", () => {
    const text =
      "A.\n\\kommentar[23.12.2026]{Markus Boden}{Passt das?}\n\\kommentar{Friedrich S}{Ja, 50\\% sicher.}\nB.";
    const items = reviewItems(text);
    expect(items.map((i) => [i.kind, i.author, i.note])).toEqual([
      ["comment", "Markus Boden", "Passt das?"],
      ["comment", "Friedrich S", "Ja, 50% sicher."],
    ]);
    const all = threads(text, items);
    expect(all).toHaveLength(1);
    expect(all[0]!.replies).toHaveLength(1);
    // Resolving removes both, whole.
    expect(text.slice(items[0]!.from, items[0]!.to)).toBe(
      "\\kommentar[23.12.2026]{Markus Boden}{Passt das?}",
    );
    expect(items[0]!.date).toBe("23.12.2026");
    expect(items[1]!.date).toBeUndefined();
    // From the line of text beside the mark: the thread, by its first mark.
    expect(commentNear(text, items, 0, 6)).toBe(items[0]);
    expect(commentNear(text, items, text.length, 6)).toBe(items[0]);
    expect(commentNear("a\n\n\n\n" + text, reviewItems("a\n\n\n\n" + text), 0, 2)).toBeNull();
  });

  it("leaves a selected line break outside the highlight", () => {
    const text = "One sentence.\nNext.";
    const edit = commentEdit(text, 0, 14, "q", null);
    expect(edit).toEqual({
      from: 0,
      to: 13,
      insert: "\\highlight[comment={q}]{One sentence.}",
    });
  });
});
