import { describe, expect, it } from "vitest";

import { chosenByDefault, diffLines, isText, ordered } from "./changes";

describe("changes", () => {
  it("chooses the texts and leaves new data alone", () => {
    const chosen = chosenByDefault([
      { path: "main.tex", kind: "modified" },
      { path: "sections/new.tex", kind: "added" },
      { path: "data/survey.csv", kind: "added" },
      { path: "figures/plot.pdf", kind: "modified" },
      { path: "old.bib", kind: "deleted" },
    ]);
    expect([...chosen].sort()).toEqual([
      "main.tex",
      "old.bib",
      "sections/new.tex",
    ]);
  });

  it("knows a text by its extension, not by a dot in a folder", () => {
    expect(isText("a.b/README")).toBe(false);
    expect(isText("yaz.toml")).toBe(true);
    expect(isText(".tex")).toBe(false);
  });

  it("puts edits before what is new", () => {
    const list = ordered([
      { path: "b.csv", kind: "added" },
      { path: "z.tex", kind: "modified" },
      { path: "a.tex", kind: "deleted" },
    ]);
    expect(list.map((change) => change.path)).toEqual([
      "a.tex",
      "z.tex",
      "b.csv",
    ]);
  });

  it("reads a diff into lines to draw", () => {
    const lines = diffLines(
      "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n same\n",
    );
    expect(lines.map((line) => line.kind)).toEqual([
      "header",
      "header",
      "header",
      "hunk",
      "removed",
      "added",
      "context",
    ]);
  });
});
