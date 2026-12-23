/**
 * The AI writing tab across the whole paper (ADR-0037 §4): following
 * `\input`, placing each mark in its file and section, and reading how well
 * a highlight's comment says the source backs the sentence.
 *
 * Here for the same reason as `aiWriting.test.ts`: the plugin has no test
 * runner of its own.
 */

import { describe, expect, it } from "vitest";

import {
  citesIn,
  includesIn,
  paperMarks,
  readPaper,
  resolveInclude,
  sectionAt,
  splitComment,
  supportOf,
  weakest,
} from "../../../../../plugins/ai/src/project";

describe("support from a highlight comment", () => {
  it("reads the level from the use line", () => {
    expect(
      supportOf(
        "AHO reports 33.4 % disruptions.\nICCCBE: partial — backs the 30 % claim",
      ),
    ).toBe("partial");
    expect(supportOf("Claim.\nEUSKA: direct — §2 exposure")).toBe("direct");
    expect(supportOf("Claim.\nLADR: none — over-generalised")).toBe("none");
  });

  it("still reads the old header format", () => {
    expect(supportOf("[AI · partial · LADR c082 · Policy] Claim")).toBe(
      "partial",
    );
  });

  it("is unknown for a plain comment", () => {
    expect(supportOf("Just a note")).toBeNull();
    expect(supportOf(null)).toBeNull();
  });

  it("does not mistake a colon in the claim for a level", () => {
    expect(supportOf("Ratio: none of the firms report it.")).toBeNull();
    expect(supportOf("Claim.\nSHORT: none")).toBe("none");
    expect(supportOf("Two findings: one, two.")).toBeNull();
  });

  it("takes the weakest of several sources", () => {
    expect(weakest(["direct", "partial"])).toBe("partial");
    expect(weakest(["direct", null, "none"])).toBe("none");
    expect(weakest([null, null])).toBeNull();
    expect(weakest(["direct"])).toBe("direct");
  });

  it("splits the claim from the use line", () => {
    expect(splitComment("Claim.\nX: direct — use")).toEqual({
      claim: "Claim.",
      use: "X: direct — use",
    });
    expect(splitComment("Only a claim")).toEqual({
      claim: "Only a claim",
      use: null,
    });
  });
});

describe("reading the paper", () => {
  it("follows \\input and \\include from the entry, skipping comments", async () => {
    const disk: Record<string, string> = {
      "main.tex":
        "\\input{sections/intro}\n% \\input{old}\n\\include{sections/method.tex}\n",
      "sections/intro.tex": "\\input{sections/sub}\n",
      "sections/sub.tex": "x",
      "sections/method.tex": "y",
    };
    const files = await readPaper("main.tex", async (path) => {
      const text = disk[path];
      if (text === undefined) throw new Error("missing");
      return text;
    });
    expect(files.map((file) => file.path)).toEqual([
      "main.tex",
      "sections/intro.tex",
      "sections/sub.tex",
      "sections/method.tex",
    ]);
  });

  it("resolves relative to the including file when the entry's folder has nothing", async () => {
    const disk: Record<string, string> = {
      "latex/main.tex": "\\input{parts/a}",
      "latex/parts/a.tex": "\\input{b}",
      "latex/parts/b.tex": "b",
    };
    const files = await readPaper("latex/main.tex", async (path) => {
      const text = disk[path];
      if (text === undefined) throw new Error("missing");
      return text;
    });
    expect(files.map((file) => file.path)).toEqual([
      "latex/main.tex",
      "latex/parts/a.tex",
      "latex/parts/b.tex",
    ]);
  });

  it("survives a file that includes itself", async () => {
    const files = await readPaper("a.tex", async () => "\\input{a}");
    expect(files).toHaveLength(1);
  });

  it("resolves include paths", () => {
    expect(resolveInclude("../x", "a/b/")).toBe("a/x.tex");
    expect(resolveInclude("./y.tex", "")).toBe("y.tex");
    expect(
      includesIn("\\input{a} % \\input{b}\n%\\include{c}\n\\subfile{d}"),
    ).toEqual(["a", "d"]);
  });
});

describe("placing marks", () => {
  const main =
    "\\section{Intro}\n\\ai[AAAAAAAA]{One \\cite{k1,k2}.}\n\\input{b}\n";
  const other =
    "\\subsection*{Method}\n\\proofed[BBBBBBBB]{Two \\citep[p.~3]{k3}.}\n";
  const files = [
    { path: "main.tex", text: main },
    { path: "b.tex", text: other },
  ];

  it("lists marks of every file in reading order, with section and cites", () => {
    const found = paperMarks(files, null);
    expect(
      found.map((m) => [m.file, m.line, m.section, m.cites, m.inEditor]),
    ).toEqual([
      ["main.tex", 2, "Intro", ["k1", "k2"], false],
      ["b.tex", 2, "Method", ["k3"], false],
    ]);
  });

  it("takes the file in the editor from the buffer, unsaved changes included", () => {
    const edited = main.replace("One", "One, edited");
    const found = paperMarks(files, {
      text: edited,
      file: "main.tex",
      joined: false,
    });
    expect(found[0]!.body).toContain("edited");
    expect(found[0]!.inEditor).toBe(true);
    expect(found[1]!.inEditor).toBe(false);
  });

  it("in a joined document, takes every mark from the buffer once, with its file", () => {
    const joined = main + other;
    const found = paperMarks(files, {
      text: joined,
      file: "main.tex",
      joined: true,
    });
    expect(found).toHaveLength(2);
    expect(found.every((m) => m.inEditor)).toBe(true);
    expect(found.map((m) => m.file)).toEqual(["main.tex", "b.tex"]);
  });

  it("finds the section and cites", () => {
    expect(sectionAt("\\section{A}\ntext\\subsection{B}\nmore", 30)).toBe("B");
    expect(sectionAt("% \\section{X}\ntext", 15)).toBeNull();
    expect(citesIn("\\textcite{a} and \\cite[see][p.~2]{b, c}")).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});
