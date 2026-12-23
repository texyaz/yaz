import { describe, expect, it } from "vitest";

import { countChanges, textDiff } from "./textDiff";

const after = (parts: ReturnType<typeof textDiff>) =>
  parts
    .filter((part) => part.kind !== "removed")
    .map((part) => part.text)
    .join("");
const before = (parts: ReturnType<typeof textDiff>) =>
  parts
    .filter((part) => part.kind !== "added")
    .map((part) => part.text)
    .join("");

describe("textDiff", () => {
  it("marks the changed words in a changed line, not the whole line", () => {
    const a = "\\section{Intro}\nSites cause a significant share of traffic.\nEnd.\n";
    const b = "\\section{Intro}\nSites cause 27\\% of traffic.\nEnd.\n";
    const parts = textDiff(a, b);
    expect(parts).toEqual([
      { kind: "same", text: "\\section{Intro}\nSites cause " },
      { kind: "removed", text: "a significant share" },
      { kind: "added", text: "27\\%" },
      { kind: "same", text: " of traffic.\nEnd.\n" },
    ]);
  });

  it("sees a mark taken off a word as the mark, not the word", () => {
    expect(textDiff("\\proofed[]{Sites cause} traffic.\n", "Sites cause traffic.\n")).toEqual([
      { kind: "removed", text: "\\proofed[]{" },
      { kind: "same", text: "Sites cause" },
      { kind: "removed", text: "}" },
      { kind: "same", text: " traffic.\n" },
    ]);
  });

  it("gives back both texts exactly, whatever changed", () => {
    const a = "one\n\ntwo  spaced\nthree\nfour";
    const b = "zero\none\ntwo spaced\n\nfour\nfive\n";
    const parts = textDiff(a, b);
    expect(after(parts)).toBe(b);
    expect(before(parts)).toBe(a);
  });

  it("handles a new file, an emptied one, and no change", () => {
    expect(textDiff("", "new\n")).toEqual([{ kind: "added", text: "new\n" }]);
    expect(textDiff("old\n", "")).toEqual([{ kind: "removed", text: "old\n" }]);
    expect(textDiff("x\n", "x\n")).toEqual([{ kind: "same", text: "x\n" }]);
    expect(countChanges(textDiff("a b\n", "a c\n"))).toEqual({ added: 1, removed: 1 });
  });
});
