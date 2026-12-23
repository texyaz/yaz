import { describe, expect, it } from "vitest";

import {
  decodeAccents,
  documentMeta,
  editableHere,
  expandMacros,
  languageIn,
  macroDefinitions,
  readProject,
  withBuffer,
} from "./documentMeta";

describe("the document, from the whole project", () => {
  const elsarticle = [
    {
      path: "main.tex",
      text:
        "\\documentclass{elsarticle}\n\\usepackage{polyglossia}\n\\setdefaultlanguage[variant=uk]{english}\n" +
        "\\input{paper_metadata}\n\\begin{document}\n\\begin{frontmatter}\n\\title{\\papertitle}\n\\input{authors}\n\\end{frontmatter}\n",
    },
    {
      path: "paper_metadata.tex",
      text: "% \\newcommand{\\papertitle}{Old}\n\\newcommand{\\papertitle}{From planning requirement to approval}\n",
    },
    {
      path: "authors.tex",
      text: "\\author[a,b]{Markus Boden\\corref{cor1}}\n\\ead{x@y}\n\\author[a]{Jan Heyer}\n\\affiliation[a]{organization={Uni}}\n",
    },
  ];

  it("resolves a macro, joins authors and reads polyglossia", () => {
    const meta = documentMeta(elsarticle, null);
    expect(meta.title.value).toBe("From planning requirement to approval");
    expect(meta.title.source).toEqual({
      kind: "macro",
      file: "main.tex",
      definedIn: "paper_metadata.tex",
    });
    expect(meta.author.value).toBe("Markus Boden, Jan Heyer");
    expect(meta.author.source.kind).toBe("several");
    expect(meta.language.value).toBe("english");
  });

  it("falls back to yaz.toml's [document]", () => {
    const meta = documentMeta(
      [{ path: "main.tex", text: "\\begin{document}" }],
      {
        title: "T",
        authors: ["A B", "C D"],
        language: "german",
      },
    );
    expect(meta.title).toEqual({ value: "T", source: { kind: "settings" } });
    expect(meta.author.value).toBe("A B, C D");
    expect(meta.language.value).toBe("ngerman");
    expect(meta.date.source.kind).toBe("none");
  });

  it("prefers the LaTeX over the settings", () => {
    const meta = documentMeta(
      [
        {
          path: "main.tex",
          text: "\\title{Real}\\author{Me}\\usepackage[ngerman]{babel}",
        },
      ],
      { title: "T", authors: ["X"], language: "english" },
    );
    expect([meta.title.value, meta.author.value, meta.language.value]).toEqual([
      "Real",
      "Me",
      "ngerman",
    ]);
    expect(meta.title.source).toEqual({ kind: "literal", file: "main.tex" });
  });

  it("prints accents as letters", () => {
    expect(
      decodeAccents(
        'J\\"urgen M{\\"u}ller, Fran\\c{c}ois, Stra\\ss e, \\\'{E}cole',
      ),
    ).toBe("Jürgen Müller, François, Straße, École");
  });

  it("splits article's \\and", () => {
    const meta = documentMeta(
      [{ path: "m.tex", text: "\\author{Ann Lee \\and Bo Kim\\thanks{x}}" }],
      null,
    );
    expect(meta.author.value).toBe("Ann Lee, Bo Kim");
  });

  it("reads macros and languages", () => {
    expect([
      ...macroDefinitions(
        "\\def\\a{x}\\newcommand\\b{y}\\newcommand{\\c}[1]{#1}",
      ),
    ]).toEqual([
      ["a", "x"],
      ["b", "y"],
    ]);
    expect(
      expandMacros(
        "\\a: \\b",
        new Map([
          ["a", "\\b"],
          ["b", "B"],
        ]),
      ),
    ).toBe("B: B");
    expect(languageIn("\\usepackage[main=english,ngerman]{babel}")).toBe(
      "ngerman",
    );
    expect(languageIn("\\setmainlanguage{german}")).toBe("ngerman");
  });

  it("follows includes and puts the buffer in place of its file", async () => {
    const disk: Record<string, string> = {
      "main.tex": "\\input{meta}\n",
      "meta.tex": "\\title{Disk}",
    };
    const files = await readProject("main.tex", async (p) => {
      if (!(p in disk)) throw new Error("missing");
      return disk[p]!;
    });
    expect(files.map((f) => f.path)).toEqual(["main.tex", "meta.tex"]);
    const live = withBuffer(files, {
      text: "\\title{Typed}",
      file: "meta.tex",
      joined: false,
    });
    expect(documentMeta(live, null).title.value).toBe("Typed");
  });

  it("lets the ribbon edit only a literal in the open file", () => {
    expect(
      editableHere({ kind: "literal", file: "a.tex" }, "a.tex", false),
    ).toBe(true);
    expect(
      editableHere({ kind: "literal", file: "b.tex" }, "a.tex", false),
    ).toBe(false);
    expect(editableHere({ kind: "settings" }, "a.tex", false)).toBe(false);
    expect(editableHere({ kind: "none" }, "a.tex", false)).toBe(true);
  });
});
