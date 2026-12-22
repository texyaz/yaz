import { describe, expect, it } from "vitest";
import {
  findInSource,
  findOnPage,
  runsOf,
  selectedWord,
  wordAt,
  wordInItems,
  sourceWords,
  spanOnPage,
} from "./words";

const runs = runsOf(
  [
    {
      str: "that the plan was checked for this site;",
      transform: [10, 0, 0, 10, 100, 700],
      width: 200,
      height: 10,
    },
    {
      str: "spot checks by re-",
      transform: [10, 0, 0, 10, 100, 688],
      width: 90,
      height: 10,
    },
  ],
  800,
);

describe("wordAt", () => {
  it("reads the word under a point, with its neighbours", () => {
    // "this" starts at character 30 of 40: 150 points in.
    const found = wordAt(runs, 252, 95);
    expect(found?.word).toBe("this");
    expect(found?.before).toEqual(["was", "checked", "for"]);
    expect(found?.after.slice(0, 2)).toEqual(["site", "spot"]);
  });

  it("is null off the text", () => {
    expect(wordAt(runs, 20, 20)).toBeNull();
  });
});

describe("findInSource", () => {
  const source = [
    "\\section{Checks}",
    "This is checked for this reason.",
    "that the plan was checked for this site; spot checks by re-",
    "viewers make this disappear.",
  ].join("\n");

  it("picks the occurrence whose neighbours match", () => {
    const at = findInSource(source, 3, {
      word: "this",
      before: ["checked", "for"],
      after: ["site"],
    });
    expect(at).not.toBeNull();
    expect(source.slice(0, at!.from).split("\n").length).toBe(3);
    expect(source.slice(at!.from, at!.to)).toBe("this");
  });

  it("does not match inside a longer word", () => {
    const at = findInSource("athis this", 1, {
      word: "this",
      before: [],
      after: [],
    });
    expect(at).toEqual({ from: 6, to: 10 });
  });

  it("counts from where the file starts in a joined buffer", () => {
    const at = findInSource(
      "other\nfile\none two",
      2,
      { word: "two", before: ["one"], after: [] },
      6,
    );
    expect(at).toEqual({ from: 15, to: 18 });
  });
});

describe("findOnPage", () => {
  it("measures a word near the line", () => {
    const box = findOnPage(runs, "this", {
      page: 1,
      x: 100,
      y: 90,
      width: 300,
      height: 12,
    } as never);
    expect(box?.x).toBeCloseTo(250);
  });
});

describe("selectedWord", () => {
  it("skips markup", () => {
    expect(selectedWord("\\textbf{plan} was")).toBe("plan");
  });
});

describe("a pick from the PDF", () => {
  it("starts past a hyphenated half and ends by counting on", async () => {
    const { endInSource, pickEnds } = await import("./words");
    const source = "information from developers to\nauthorities, and to them.";
    const ends = pickEnds({
      start: { page: 1, x: 0, y: 0 },
      end: { page: 1, x: 0, y: 0 },
      words: ["tion", "from", "developers", "to"],
    })!;
    expect(ends.firsts.map((w) => w.word)).toEqual([
      "tion",
      "from",
      "developers",
    ]);
    const from = source.indexOf("from");
    expect(
      source.slice(
        from,
        endInSource(source, from, ["from", "developers", "to"])!,
      ),
    ).toBe("from developers to");
    expect(
      source.slice(
        from,
        endInSource(source, from, [
          "from",
          "developers",
          "to",
          "authorities",
          "and",
          "to",
        ])!,
      ),
    ).toBe("from developers to\nauthorities, and to");
  });
});

describe("exact words from the text layer", () => {
  const items = ["The London Plan requires a Construction Logistics Plan (CLP) for", "", "construc-", "", "8", "tion and the CLP Guidance of Transport for London."];

  it("reads the word at a character, hyphenated halves joined", () => {
    expect(wordInItems(items, 0, 58)?.word).toBe("CLP");
    expect(wordInItems(items, 5, 1)?.word).toBe("construction");
    expect(wordInItems(items, 2, 2)?.word).toBe("construction");
    expect(wordInItems(items, 5, 1)?.after).toEqual(["and", "the", "CLP"]);
  });

  it("finds a source selection on the page, not just its first word", () => {
    const words = sourceWords(
      "CLP Guidance of\nTransport for London~\\citep{tfl2020} and % note\n",
    );
    expect(words).toEqual(["CLP", "Guidance", "of", "Transport", "for", "London", "and"]);
    const span = spanOnPage(items, [0, 0, 12, 12, 24, 24], words.slice(0, 6), { x: 0, y: 0, width: 100, height: 10 });
    expect(span).toEqual({ startItem: 5, startOffset: 13, endItem: 5, endOffset: 49 });
  });
});
