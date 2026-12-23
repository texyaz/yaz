/**
 * The AI writing plugin's pure parts: the marks, the word diff, and how the
 * journal pairs what the AI wrote with what the author made of it (ADR-0039).
 *
 * Here rather than in the plugin's repository for the same reason as
 * `zoteroDrop.test.ts`: the plugin has no test runner of its own.
 */

import { describe, expect, it } from "vitest";

import {
  highlightKeys,
  marks,
  similarity,
  wordDiff,
} from "../../../../../plugins/ai/src/marks";
import {
  lessons,
  originalFor,
  wasEdited,
  type Entry,
} from "../../../../../plugins/ai/src/journal";

describe("marks", () => {
  it("finds \\ai and \\proofed with their keys and body", () => {
    const text =
      "A. \\ai[AAAA1111,BBBB2222]{One \\cite{x}.} B. \\proofed[CCCC3333]{Two.}";
    const found = marks(text);
    expect(found.map((m) => [m.kind, m.keys, m.body])).toEqual([
      ["ai", ["AAAA1111", "BBBB2222"], "One \\cite{x}."],
      ["proofed", ["CCCC3333"], "Two."],
    ]);
    expect(text.slice(found[0]!.bodyFrom, found[0]!.bodyTo)).toBe(
      "One \\cite{x}.",
    );
    expect(text.slice(found[0]!.from, found[0]!.to)).toBe(
      "\\ai[AAAA1111,BBBB2222]{One \\cite{x}.}",
    );
  });

  it("skips marks in comments and marks never closed", () => {
    expect(marks("% \\ai[AAAA1111]{gone}\n\\ai[BBBB2222]{open")).toEqual([]);
    expect(marks("50\\% \\ai[AAAA1111]{kept}")).toHaveLength(1);
  });
});

describe("highlightKeys", () => {
  it("reads an array, a JSON string of one, or a plain list", () => {
    expect(highlightKeys(["AAAA1111", "BBBB2222"])).toEqual([
      "AAAA1111",
      "BBBB2222",
    ]);
    expect(highlightKeys('["AAAA1111","BBBB2222"]')).toEqual([
      "AAAA1111",
      "BBBB2222",
    ]);
    expect(highlightKeys("AAAA1111, BBBB2222")).toEqual([
      "AAAA1111",
      "BBBB2222",
    ]);
    expect(highlightKeys("AAAA1111")).toEqual(["AAAA1111"]);
    expect(highlightKeys(undefined)).toEqual([]);
  });
});

describe("wordDiff", () => {
  it("shows which words the author changed, ignoring re-wrapping", () => {
    expect(
      wordDiff(
        "The sector accounts for a significant share.",
        "The sector\n accounts for 27% share.",
      ),
    ).toEqual([
      { kind: "same", text: "The sector accounts for" },
      { kind: "removed", text: "a significant" },
      { kind: "added", text: "27%" },
      { kind: "same", text: "share." },
    ]);
    expect(similarity("a b c d", "a b c d")).toBe(1);
    expect(similarity("a b c d", "w x y z")).toBe(0);
  });
});

describe("the journal", () => {
  const inserted = (
    text: string,
    keys = ["AAAA1111"],
    project = "paper",
  ): Entry => ({
    kind: "inserted",
    at: "2026-11-24T10:00:00Z",
    project,
    keys,
    text,
  });

  it("pairs a mark with the closest insert on the same highlight in the same paper", () => {
    const entries = [
      inserted("Cities grow fast."),
      inserted("Construction causes a quarter of urban freight traffic."),
      inserted(
        "Construction causes a quarter of urban freight traffic.",
        ["AAAA1111"],
        "other",
      ),
      inserted("Unrelated.", ["BBBB2222"]),
    ];
    const mark = {
      keys: ["AAAA1111"],
      body: "Construction causes about a quarter of urban freight.",
    };
    const found = originalFor(entries, mark, "paper");
    expect(found?.text).toBe(
      "Construction causes a quarter of urban freight traffic.",
    );
    expect(wasEdited(found, mark.body)).toBe(true);
    expect(
      wasEdited(
        found,
        "Construction causes a quarter\nof urban freight traffic.",
      ),
    ).toBe(false);
    expect(
      originalFor(entries, { keys: ["CCCC3333"], body: "x" }, "paper"),
    ).toBeNull();
  });

  it("learns from rewrites and rejects, newest first, across papers", () => {
    const entries: Entry[] = [
      {
        kind: "proofed",
        at: "1",
        project: "p1",
        keys: ["A"],
        ai: "a big share",
        human: "27%",
        highlight: null,
        citationKey: null,
      },
      {
        kind: "proofed",
        at: "2",
        project: "p1",
        keys: ["A"],
        ai: "kept as is",
        human: "kept  as is",
        highlight: null,
        citationKey: null,
      },
      {
        kind: "rejected",
        at: "3",
        project: "p2",
        keys: ["B"],
        ai: "overclaim",
        human: "overclaim",
        highlight: "passage",
        citationKey: null,
      },
      {
        kind: "proofed",
        at: "4",
        project: "p2",
        keys: ["C"],
        ai: "utilise",
        human: "use",
        highlight: null,
        citationKey: null,
      },
    ];
    const learned = lessons(entries, 10);
    expect(learned.rewritten.map((r) => r.authorMadeIt)).toEqual([
      "use",
      "27%",
    ]);
    expect(learned.rejected).toEqual([
      { paper: "p2", aiWrote: "overclaim", highlight: "passage" },
    ]);
    expect(learned.acceptedUnchanged).toBe(1);
    expect(learned.decided).toBe(4);
  });
});

describe("finalising a file", () => {
  /** The least of an app that `Writing.finalise` touches. */
  function standIn(text: string) {
    const state = { text, journal: [] as Record<string, unknown>[], versions: [] as string[] };
    const notices: string[] = [];
    const app = {
      project: { root: "/papers/demo", entry: "main.tex" },
      editor: {
        getText: () => state.text,
        getSelection: () => ({ from: 0, to: 0 }),
        revealRange: () => {},
        replaceRange: (from: number, to: number, insert: string) => {
          state.text = state.text.slice(0, from) + insert + state.text.slice(to);
        },
      },
      workspace: {
        currentFile: () => "main.tex",
        isJoined: () => false,
        openFile: async () => {},
      },
      fs: { readText: async () => state.text },
      journal: {
        read: async () => [...state.journal],
        append: async (entry: Record<string, unknown>) => void state.journal.push(entry),
      },
      settings: { get: async () => null, set: async () => {} },
      notices: { show: (key: string) => void notices.push(key) },
      zotero: { highlight: async () => null },
      vcs: {
        commitDocument: async (message: string) => {
          state.versions.push(`${message.split("\n")[0]} :: ${state.text}`);
          return null;
        },
      },
    };
    return { app, state, notices };
  }

  it("turns every proofed sentence into plain text, between two versions", async () => {
    const { Writing } = await import("../../../../../plugins/ai/src/writing");
    const { app, state, notices } = standIn(
      "A. \\proofed[AAAA1111]{One \\textbf{bold {nested}} \\citep{x}.} B. \\proofed[]{Two.} C.",
    );
    state.journal.push({
      kind: "inserted",
      at: "t",
      project: "demo",
      keys: ["AAAA1111"],
      text: "One bold claim \\citep{x}.",
    });
    const removed = await new Writing(app as never).finalise("main.tex");

    expect(removed).toBe(2);
    expect(state.text).toBe("A. One \\textbf{bold {nested}} \\citep{x}. B. Two. C.");
    // With the marks first, without them second: the history holds both.
    expect(state.versions.map((v) => v.split(" :: ")[0])).toEqual([
      "Proofed: main.tex (with marks)",
      "Finalised: main.tex (marks removed)",
    ]);
    expect(state.versions[0]).toContain("\\proofed[AAAA1111]");
    expect(state.versions[1]).not.toContain("\\proofed");
    const kept = state.journal.filter((entry) => entry["kind"] === "finalised");
    expect(kept).toHaveLength(2);
    expect(kept[0]).toMatchObject({
      file: "main.tex",
      ai: "One bold claim \\citep{x}.",
      changed: true,
    });
    expect(notices).toEqual(["ai-notice-finalised"]);
  });

  it("leaves a file alone while one sentence is still unchecked", async () => {
    const { Writing } = await import("../../../../../plugins/ai/src/writing");
    const text = "\\proofed[AAAA1111]{One.} \\ai[BBBB2222]{Two.}";
    const { app, state, notices } = standIn(text);
    expect(await new Writing(app as never).finalise("main.tex")).toBe(0);
    expect(state.text).toBe(text);
    expect(state.versions).toEqual([]);
    expect(notices).toEqual(["ai-notice-not-all-proofed"]);
  });
});
