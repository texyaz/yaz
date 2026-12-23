import { describe, expect, it } from "vitest";

import { checkFormalities, checkStyle, findQuote, readCheck, styleAuthors } from "./check";

const formal = {
  figures: { words: 7945, pages: null, language: "en" },
  findings: [
    { rule: "limit.words", severity: "error", message: "Too long", file: "main.tex", line: 3, quote: "long text" },
  ],
};
const style = {
  lang: "en",
  results: [
    {
      login: "mb",
      name: "M B",
      lang: "en",
      figures: [{ key: "sentence-length", draft: 24, reference: 21, verdict: "high" }],
      wordFindings: [
        { word: "crucial", draft: 9, reference: 0, kind: "overused", severity: "warning", label: "Used too often", at: [{ file: "a.tex", line: 4 }, { file: "a.tex", line: 9 }] },
      ],
      places: [{ file: "a.tex", line: 2, kind: "question", severity: "warning", label: "Question", quote: "Why so?" }],
    },
    { login: "x", name: "X", lang: "en", missing: true },
  ],
};

describe("reading a paper check", () => {
  it("turns both answers into hits with a file, a line and the words", () => {
    const check = readCheck(formal, style);
    expect(check.counts).toEqual([
      { key: "words", value: 7945 },
      { key: "language", value: "en" },
    ]);
    expect(check.formalities).toEqual([
      { id: "limit.words", severity: "error", message: "Too long", file: "main.tex", line: 3, quote: "long text" },
    ]);
    expect(check.styles[0]!.hits.map((hit) => [hit.id, hit.file, hit.line, hit.quote])).toEqual([
      ["question", "a.tex", 2, "Why so?"],
      ["overused", "a.tex", 4, "crucial"],
    ]);
    expect(check.styles[0]!.figures[0]).toMatchObject({ verdict: "high", draft: 24 });
    expect(check.styles[1]).toMatchObject({ missing: true, hits: [] });
  });

  it("survives an answer with nothing in it", () => {
    expect(readCheck(null, {})).toEqual({ counts: [], formalities: [], styles: [] });
  });

  const answering = (seen: string[]) =>
    (async (url: string, init?: RequestInit) => {
      seen.push(`${init?.method} ${url} ${(init?.body as string) ?? ""}`.trim());
      const body = url.includes("/styles?")
        ? { styles: [{ login: "mb", name: "M B", own: true }, { login: "x", name: "X" }, { name: "nobody" }] }
        : url.includes("style")
          ? style
          : { ...formal, formalities: { venue: { name: "Case Studies", short: "CSTP" } } };
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;

  it("checks the formalities of the venue the paper is aimed at", async () => {
    const seen: string[] = [];
    const check = await checkFormalities("/p/clp", "main.tex", "de-DE", answering(seen));
    expect(check.venue).toBe("Case Studies");
    expect(check.hits).toHaveLength(1);
    expect(seen).toEqual([
      'POST /papertool/api/v1/formalities/check?project=%2Fp%2Fclp&locale=de {"path":"main.tex"}',
    ]);
  });

  it("checks the style of the authors picked, or of all", async () => {
    const seen: string[] = [];
    expect(await styleAuthors("/p/clp", answering(seen))).toEqual([
      { login: "mb", name: "M B", own: true },
      { login: "x", name: "X", own: false },
    ]);
    expect(await checkStyle("/p/clp", "main.tex", "en", ["mb"], answering(seen))).toHaveLength(2);
    await checkStyle("/p/clp", "main.tex", "en", null, answering(seen));
    expect(seen.slice(1)).toEqual([
      'POST /papertool/api/v1/style/check?project=%2Fp%2Fclp&locale=en {"path":"main.tex","authors":["mb"]}',
      'POST /papertool/api/v1/style/check?project=%2Fp%2Fclp&locale=en {"path":"main.tex"}',
    ]);
  });

  it("says what the papertool said when it refuses", async () => {
    const fetcher = (async () =>
      new Response(JSON.stringify({ error: "not shared" }), { status: 404 })) as unknown as typeof fetch;
    await expect(checkFormalities("/p", "main.tex", "en", fetcher)).rejects.toThrow("not shared");
  });
});

describe("finding a hit's words", () => {
  const text = "one two\nthree two\nfour two\n";
  it("takes the occurrence nearest the line", () => {
    expect(findQuote(text, "two", 3)).toEqual({ from: 23, to: 26 });
    expect(findQuote(text, "two", 1)).toEqual({ from: 4, to: 7 });
  });
  it("stays inside the file's part of a joined buffer", () => {
    expect(findQuote(text, "two", 1, 8, 17)).toEqual({ from: 14, to: 17 });
    expect(findQuote(text, "five", 1)).toBeNull();
    expect(findQuote(text, null, 1)).toBeNull();
  });
});
