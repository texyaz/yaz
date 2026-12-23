/**
 * "Check paper": the papertool measures the paper against the venue's
 * formalities and against the writing style of each author (paper connect v1).
 *
 * The papertool holds what is checked against, and does the measuring: the
 * venue's limits, and each person's style analysis, which is theirs and
 * contains text from published work. yaz asks and shows the answer where the
 * text is. Nothing of an answer is kept: not in the project, not in the
 * journal, not in a log.
 */

import { CONNECT } from "../tasks/papertool";

/** How much a hit matters, as the papertool grades it. */
export type Severity = "error" | "warning" | "info";

/** A place in the paper a hit is about. `file` is relative to the project. */
export interface Hit {
  /** What it is about: a formalities rule, or a kind of style hit. */
  id: string;
  severity: Severity;
  /** The papertool's own sentence about it, in the language asked for. */
  message: string;
  file: string | null;
  line: number | null;
  /** The exact words meant, where there are any. */
  quote: string | null;
}

/** One measured figure of the draft beside what it is compared with. */
export interface Figure {
  key: string;
  draft: number | string | null;
  reference: number | string | null;
  verdict: "ok" | "high" | "low" | null;
  note: string | null;
}

/** The paper against one author's style. */
export interface StyleResult {
  login: string;
  name: string;
  /** No reference texts of this person in the paper's language. */
  missing: boolean;
  figures: Figure[];
  hits: Hit[];
}

export interface PaperCheck {
  /** Word count and the like, as the papertool counted them. */
  counts: { key: string; value: number | string }[];
  formalities: Hit[];
  styles: StyleResult[];
}

type Json = Record<string, unknown>;

const text = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const severity = (value: unknown): Severity =>
  value === "error" || value === "info" ? value : "warning";
const list = (value: unknown): Json[] =>
  Array.isArray(value) ? (value.filter((each) => each && typeof each === "object") as Json[]) : [];

/** A formalities finding or a style place, as one shape. */
function hit(sent: Json, idKey: "rule" | "kind"): Hit {
  return {
    id: text(sent[idKey]) ?? "",
    severity: severity(sent["severity"]),
    message: text(sent["message"]) ?? text(sent["label"]) ?? text(sent[idKey]) ?? "",
    file: text(sent["file"]),
    line: number(sent["line"]),
    quote: text(sent["quote"]),
  };
}

/** Read the two answers into what the panel shows. Unknown fields are left. */
export function readCheck(formalities: unknown, style: unknown): PaperCheck {
  const formal = (formalities ?? {}) as Json;
  const counted = (formal["figures"] ?? {}) as Json;
  const counts = Object.entries(counted)
    .filter(([, value]) => typeof value === "number" || typeof value === "string")
    .map(([key, value]) => ({ key, value: value as number | string }));

  const styles = list(((style ?? {}) as Json)["results"]).map((result): StyleResult => {
    const words = list(result["wordFindings"]).flatMap((word): Hit[] => {
      const base = {
        id: text(word["kind"]) ?? "",
        severity: severity(word["severity"]),
        message: `${text(word["label"]) ?? text(word["kind"]) ?? ""}: ${text(word["word"]) ?? ""}`,
        quote: text(word["word"]),
      };
      const at = list(word["at"]);
      // A word used too often is one hit with its first place, not forty.
      const first = at[0];
      return [{ ...base, file: text(first?.["file"]), line: number(first?.["line"]) }];
    });
    return {
      login: text(result["login"]) ?? "",
      name: text(result["name"]) ?? text(result["login"]) ?? "",
      missing: result["missing"] === true,
      figures: list(result["figures"]).map((figure) => ({
        key: text(figure["label"]) ?? text(figure["key"]) ?? "",
        draft: (figure["draft"] as number | string | null) ?? null,
        reference: (figure["reference"] as number | string | null) ?? null,
        verdict:
          figure["verdict"] === "ok" || figure["verdict"] === "high" || figure["verdict"] === "low"
            ? figure["verdict"]
            : null,
        note: text(figure["note"]),
      })),
      hits: [...list(result["places"]).map((place) => hit(place, "kind")), ...words],
    };
  });

  return {
    counts,
    formalities: list(formal["findings"]).map((finding) => hit(finding, "rule")),
    styles,
  };
}

/** Somebody whose style the paper can be checked against. */
export interface Author {
  login: string;
  name: string;
  /** The signed-in person's own style. */
  own: boolean;
}

/** What the venue asks for, as far as the papertool knows it. */
export interface FormalitiesCheck {
  /** The venue the paper is aimed at, or null where none is entered. */
  venue: string | null;
  counts: { key: string; value: number | string }[];
  hits: Hit[];
}

type Fetcher = typeof fetch;
const page: Fetcher = (...args) => fetch(...args);

function query(project: string, language: string): string {
  return `?project=${encodeURIComponent(project)}&locale=${language.startsWith("de") ? "de" : "en"}`;
}

async function ask(fetcher: Fetcher, url: string, body?: unknown): Promise<Json> {
  const response = await fetcher(url, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer = (await response.json().catch(() => null)) as Json | null;
  if (!response.ok) throw new Error(text(answer?.["error"]) ?? `papertool answered ${response.status}`);
  return answer ?? {};
}

/** The venue's formalities against the paper `entry` starts. */
export async function checkFormalities(
  project: string,
  entry: string,
  language: string,
  fetcher: Fetcher = page,
): Promise<FormalitiesCheck> {
  const answer = await ask(fetcher, `${CONNECT}/formalities/check${query(project, language)}`, {
    path: entry,
  });
  const venue = (((answer["formalities"] ?? {}) as Json)["venue"] ?? {}) as Json;
  const read = readCheck(answer, null);
  return {
    venue: text(venue["name"]) ?? text(venue["short"]),
    counts: read.counts,
    hits: read.formalities,
  };
}

/** Whose style the paper can be checked against: the writer's and the released ones. */
export async function styleAuthors(project: string, fetcher: Fetcher = page): Promise<Author[]> {
  const answer = await ask(
    fetcher,
    `${CONNECT}/styles?project=${encodeURIComponent(project)}&brief=1`,
  );
  return list(answer["styles"])
    .map((style) => ({
      login: text(style["login"]) ?? "",
      name: text(style["name"]) ?? text(style["login"]) ?? "",
      own: style["own"] === true,
    }))
    .filter((author) => author.login !== "");
}

/**
 * The paper against the style of `authors` (logins), or of everybody who
 * released theirs when none are named.
 */
export async function checkStyle(
  project: string,
  entry: string,
  language: string,
  authors: readonly string[] | null,
  fetcher: Fetcher = page,
): Promise<StyleResult[]> {
  const answer = await ask(fetcher, `${CONNECT}/style/check${query(project, language)}`, {
    path: entry,
    ...(authors ? { authors } : {}),
  });
  return readCheck(null, answer).styles;
}

/**
 * Where a hit's words are in `text`: the occurrence of the quote nearest its
 * line, between `from` and `to` (one file's part of a buffer holding several).
 */
export function findQuote(
  text: string,
  quote: string | null,
  line: number | null,
  from = 0,
  to = text.length,
): { from: number; to: number } | null {
  if (!quote) return null;
  let lineStart = from;
  for (let current = 1; line !== null && current < line; current += 1) {
    const next = text.indexOf("\n", lineStart);
    if (next === -1 || next >= to) break;
    lineStart = next + 1;
  }
  // The first at or after the line's start; a line that moved up a little is
  // the nearest one before it.
  let best: number | null = null;
  for (let at = text.indexOf(quote, from); at !== -1 && at < to; at = text.indexOf(quote, at + 1)) {
    if (at >= lineStart) {
      if (best === null || at - lineStart < 2000) best = at;
      break;
    }
    best = at;
  }
  return best === null ? null : { from: best, to: best + quote.length };
}
