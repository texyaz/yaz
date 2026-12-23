/**
 * What a command *means*, as opposed to what it looks like.
 *
 * `\ref{fig:ablauf}` is five words of markup standing for one number, and
 * `\gls{BIM}` — which the thesis this was built against uses 561 times — is a
 * key standing for a word. Rendering them as themselves is what makes rich
 * text a view of the document rather than a prettier view of the source.
 *
 * # Read from the buffer, and honest about it
 *
 * A section number here is counted the way LaTeX counts, not read from a build.
 * That is right often enough to be useful and wrong in exactly the cases the
 * author has changed the counters by hand, so the number is shown as the
 * editor's own reading and a reference whose target is not in the buffer says
 * so instead of guessing.
 *
 * # One walk
 *
 * Everything below takes an already-gathered list of brace commands rather than
 * scanning for itself. A decoration pass runs over the whole document on every
 * keystroke (ADR-0015), and eight scanners each walking a joined manuscript
 * would be eight times the budget for constructs that are a few characters
 * each.
 */

import {
  braceCommands,
  matchBrace,
  matchBracket,
  plainText,
} from "./structure";
import { Kind, commentRanges, tokensIn, within } from "./tokens";
import { commandsOfKind, renderingOf } from "./vocabulary";
import type { BraceCommand, Heading } from "./structure";

/**
 * Every one-argument command the preview draws, as the vocabulary knows them.
 *
 * Read rather than listed, because half of them are a plugin's: `\ref` is
 * LaTeX's and `\parencite` is biblatex's, and which of those is present depends
 * on what is installed ([`vocabulary.ts`](./vocabulary.ts)).
 */
export function semanticCommands(): string[] {
  return [
    ...commandsOfKind("reference"),
    ...commandsOfKind("citation"),
    ...commandsOfKind("glossary"),
    ...commandsOfKind("quotation"),
    ...commandsOfKind("label"),
    ...commandsOfKind("caption"),
    ...commandsOfKind("tracking"),
  ];
}

/** One occurrence, sorted into what it is. */
export interface Occurrence {
  /** The command, without the backslash. */
  command: string;
  /** What is in the braces, trimmed. */
  key: string;
  from: number;
  to: number;
  argFrom: number;
  argTo: number;
  /**
   * The optional `[...]`, where the command took one.
   *
   * Content for some commands rather than configuration: `	extquote`'s
   * optional argument is the citation the quotation is attributed to.
   */
  optFrom: number | null;
  optTo: number | null;
}

/** Everything the pass needs, from one walk of the commands. */
export interface Semantics {
  labels: Occurrence[];
  references: Occurrence[];
  citations: Occurrence[];
  glossary: Occurrence[];
  quotations: Occurrence[];
  captions: Occurrence[];
}

/** Sort every semantic command in the text into its kind. */
export function semantics(
  text: string,
  commands: BraceCommand[] = braceCommands(text, semanticCommands()),
): Semantics {
  const found: Semantics = {
    labels: [],
    references: [],
    citations: [],
    glossary: [],
    quotations: [],
    captions: [],
  };

  for (const command of commands) {
    const occurrence: Occurrence = {
      command: command.command,
      key: text.slice(command.argFrom, command.argTo).trim(),
      from: command.from,
      to: command.to,
      argFrom: command.argFrom,
      argTo: command.argTo,
      optFrom: command.optFrom,
      optTo: command.optTo,
    };

    const rendering = renderingOf(command.command);
    if (rendering?.kind === "quotation" && rendering.leading) {
      // What was read as the passage is the first of the arguments in front
      // of it. Without this `\foreignquote{english}{shall}` quoted the word
      // "english" and left the passage standing beside it in braces.
      if (!pastLeading(text, occurrence, rendering.leading)) continue;
    }

    // Sorted by what the vocabulary says the command *means*, not by its
    // name — which is what lets a plugin's `\parencite` land in the same list
    // as LaTeX's `\cite` without this module knowing that either exists.
    switch (renderingOf(command.command)?.kind) {
      case "label":
        found.labels.push(occurrence);
        break;
      case "reference":
        found.references.push(occurrence);
        break;
      case "citation":
        found.citations.push(occurrence);
        break;
      case "glossary":
        found.glossary.push(occurrence);
        break;
      case "quotation":
        found.quotations.push(occurrence);
        break;
      case "caption":
        found.captions.push(occurrence);
        break;
      default:
        break;
    }
  }

  return found;
}

/**
 * Move an occurrence's argument past the brace groups in front of it.
 *
 * `leading` counts them, and the first has already been read as the argument.
 * An option may sit between them and the passage, which is where
 * `\foreigntextquote{french}[\cite{key}]{…}` keeps its source.
 */
function pastLeading(
  text: string,
  occurrence: Occurrence,
  leading: number,
): boolean {
  let cursor = occurrence.to;
  for (let skipped = 1; skipped < leading; skipped += 1) {
    if (text[cursor] !== "{") return false;
    const end = matchBrace(text, cursor);
    if (end === null) return false;
    cursor = end;
  }
  if (text[cursor] === "[") {
    const close = matchBracket(text, cursor);
    if (close === null) return false;
    occurrence.optFrom = cursor + 1;
    occurrence.optTo = close - 1;
    cursor = close;
  }
  if (text[cursor] !== "{") return false;
  const end = matchBrace(text, cursor);
  if (end === null) return false;
  occurrence.argFrom = cursor + 1;
  occurrence.argTo = end - 1;
  occurrence.to = end;
  occurrence.key = text.slice(occurrence.argFrom, occurrence.argTo).trim();
  return true;
}

/**
 * The number LaTeX would print for each heading, e.g. `3.5.2`.
 *
 * Counted from the headings themselves. A starred heading takes no number and
 * does not advance the counter, which is what the star means. `\part` is
 * numbered separately in every class that has it and is therefore left out of
 * the dotted number rather than being made its first component.
 *
 * `\paragraph` and below are unnumbered in the standard classes, so they get
 * nothing — which is also why a `\ref` to one shows its title instead.
 */
export function sectionNumbers(
  headings: readonly Heading[],
  appendix: number | null = null,
): Map<number, string> {
  const numbers = new Map<number, string>();
  // One counter per level, indexed as `Heading.level`.
  const counters = [0, 0, 0, 0, 0, 0, 0];
  /** Levels that carry a number in the standard classes. */
  const DEEPEST_NUMBERED = 4;
  // `\appendix` restarts the document's top level — chapters in a book,
  // sections in an article — and letters it: A, B, A.1.
  const top = Math.min(
    ...headings
      .filter((heading) => !heading.starred && heading.level > 0)
      .map((heading) => heading.level),
  );
  let lettered = false;

  for (const heading of headings) {
    if (heading.starred || heading.level === 0) continue;
    if (heading.level > DEEPEST_NUMBERED) continue;

    if (!lettered && appendix !== null && heading.from > appendix) {
      lettered = true;
      counters[top] = 0;
    }
    counters[heading.level] = (counters[heading.level] ?? 0) + 1;
    for (
      let deeper = heading.level + 1;
      deeper < counters.length;
      deeper += 1
    ) {
      counters[deeper] = 0;
    }
    // Leading zeros are levels the document does not use. An article has no
    // `\chapter`, so its chapter counter never moves, and including it numbered
    // the first section "0.1" — in the outline and in every cross-reference.
    // LaTeX prints "1", because in `article` the section *is* the top level.
    //
    // Only leading ones are dropped. A `\subsection` that appears before any
    // `\section` really does print "1.0.1", and that zero is the document
    // saying something rather than the counter never having started.
    const parts: (number | string)[] = counters.slice(1, heading.level + 1);
    if (lettered && heading.level >= top) {
      parts[top - 1] = letter(counters[top] ?? 0);
    }
    while (parts.length > 1 && parts[0] === 0) parts.shift();
    numbers.set(heading.from, parts.join("."));
  }

  return numbers;
}

/** A counter as `\Alph` prints it: 1 is A, 26 is Z. */
function letter(value: number): string {
  return value >= 1 && value <= 26
    ? String.fromCharCode(64 + value)
    : String(value);
}

/**
 * Where the document's `\appendix` stands, or null when it has none.
 *
 * The headings after it are numbered A, B, … and a reference to one of its
 * chapters says "Anhang A".
 */
export function appendixAt(text: string): number | null {
  for (const token of tokensIn(text)) {
    if (token.kind === Kind.Command && token.name === "appendix")
      return token.at;
  }
  return null;
}

/** What a label names, and how to describe it. */
export interface Target {
  /** The label's key. */
  key: string;
  /** What LaTeX would print for a `\ref` to it — a number, where there is one. */
  number: string | null;
  /** The heading, caption or environment it belongs to. */
  title: string;
  /** What kind of thing it is, as a message-key suffix. */
  kind: "heading" | "figure" | "table" | "equation" | "unknown";
  /**
   * What the document itself calls this kind of thing, where it has a word.
   *
   * A reference to a statement declared as "Hypothese" prints that word, and
   * no catalogue of the interface's can know it.
   */
  name?: string;
  /**
   * The heading command it belongs to, without the backslash, for a heading.
   *
   * What a `\cref` calls it depends on it: a chapter is "Kapitel" and a
   * section "Abschnitt", though both are headings. A chapter after
   * `\appendix` is `appendix` here, because it is called "Anhang".
   */
  heading?: string;
  /** Where to go when the reference is clicked. */
  at: number;
}

/** Environments whose captions are numbered separately from the sections. */
const FLOATS: Record<string, "figure" | "table"> = {
  figure: "figure",
  "figure*": "figure",
  wrapfigure: "figure",
  table: "table",
  "table*": "table",
  longtable: "table",
  sidewaystable: "table",
};

/**
 * Everything the document labels, by key.
 *
 * A label belongs to whatever encloses or precedes it: inside a figure it
 * names the figure, and after a heading it names the section. That is not a
 * convention this imposes — it is how LaTeX's `\label` works, since the label
 * takes whichever counter was last stepped.
 */
export function targets(
  text: string,
  headings: readonly Heading[],
  labels: readonly Occurrence[],
  floats: readonly {
    name: string;
    from: number;
    to: number;
    bodyFrom: number;
    bodyTo: number;
  }[],
  captions: readonly Occurrence[],
): Map<string, Target> {
  const appendix = appendixAt(text);
  const numbers = sectionNumbers(headings, appendix);
  // The level the appendix letters: chapters in a book, sections in an article.
  const top = Math.min(
    ...headings
      .filter((heading) => !heading.starred && heading.level > 0)
      .map((heading) => heading.level),
  );
  // Parts have a counter of their own, printed in Roman numerals by every
  // standard class: `\cref` to the second part prints "Teil II".
  const partNumbers = new Map<number, string>();
  let parts = 0;
  for (const heading of headings) {
    if (heading.level !== 0 || heading.starred) continue;
    parts += 1;
    partNumbers.set(heading.from, romanNumeral(parts));
  }
  const found = new Map<string, Target>();

  // Float counters run separately from the section counters, and in the
  // standard classes they are prefixed by the chapter — which is why this
  // counts chapters as it goes rather than numbering the floats afterwards.
  const counted = new Map<string, number>();
  const floatNumber = (kind: "figure" | "table", at: number): string => {
    const chapter = chapterBefore(headings, numbers, at);
    const key = `${kind}:${chapter}`;
    const next = (counted.get(key) ?? 0) + 1;
    counted.set(key, next);
    return chapter ? `${chapter}.${next}` : String(next);
  };

  const numberedFloats = new Map<
    (typeof floats)[number],
    { kind: "figure" | "table"; number: string }
  >();
  for (const float of floats) {
    const kind = FLOATS[float.name];
    if (!kind) continue;
    numberedFloats.set(float, { kind, number: floatNumber(kind, float.from) });
  }

  for (const label of labels) {
    const float = floats.find(
      (candidate) =>
        label.from >= candidate.bodyFrom && label.to <= candidate.bodyTo,
    );
    const numbered = float ? numberedFloats.get(float) : undefined;

    if (float && numbered) {
      const caption = captions.find(
        (candidate) =>
          candidate.from >= float.bodyFrom && candidate.to <= float.bodyTo,
      );
      found.set(label.key, {
        key: label.key,
        number: numbered.number,
        title: caption
          ? plainText(text.slice(caption.argFrom, caption.argTo))
          : "",
        kind: numbered.kind,
        at: caption ? caption.argFrom : float.from,
      });
      continue;
    }

    const heading = lastHeadingBefore(headings, label.from);
    found.set(label.key, {
      key: label.key,
      number: heading
        ? (numbers.get(heading.from) ?? partNumbers.get(heading.from) ?? null)
        : null,
      title: heading ? plainText(heading.title) : "",
      kind: heading ? "heading" : "unknown",
      ...(heading
        ? {
            heading:
              appendix !== null &&
              heading.from > appendix &&
              heading.level === top
                ? "appendix"
                : heading.command,
          }
        : {}),
      at: heading ? heading.titleFrom : label.from,
    });
  }

  return found;
}

/** The heading a label sits under, or null when it sits above them all. */
function lastHeadingBefore(
  headings: readonly Heading[],
  at: number,
): Heading | null {
  let found: Heading | null = null;
  for (const heading of headings) {
    if (heading.to > at) break;
    found = heading;
  }
  return found;
}

/** The chapter number in force at an offset, as a float's prefix. */
function chapterBefore(
  headings: readonly Heading[],
  numbers: ReadonlyMap<number, string>,
  at: number,
): string {
  let chapter = "";
  for (const heading of headings) {
    if (heading.from > at) break;
    if (heading.level === 1) chapter = numbers.get(heading.from) ?? chapter;
  }
  return chapter;
}

/**
 * Spacing commands, and the character each one sets.
 *
 * `z.\,B.` is how German typography sets an abbreviation, and showing the
 * `\,` between the letters is the difference between reading a sentence and
 * reading its source. The widths are LaTeX's own: a thin space is 1/6 em, a
 * `\;` is thick, and `~` is an ordinary space that will not break.
 */
export const SPACES: Record<string, string> = {
  ",": " ",
  ":": " ",
  ";": " ",
  "!": "",
  " ": " ",
};

/** One spacing command in the text. */
export interface Spacing {
  from: number;
  to: number;
  /** What to draw instead. */
  character: string;
}

/**
 * Every spacing command, including the tie `~`.
 *
 * A tie is not a backslash command, so it is found here rather than through
 * `braceCommands`, and it is drawn as a non-breaking space — which is what it
 * is, and which stops `Abschnitt~3.5` breaking across a line.
 */
export function spacings(text: string): Spacing[] {
  const found: Spacing[] = [];

  for (const token of tokensIn(text)) {
    // A tie is not a backslash command, which is why the index carries it: `~`
    // is an ordinary space that will not break, and `Abschnitt~3.5` relies on
    // exactly that.
    if (token.kind === Kind.Special && token.character === "~") {
      found.push({ from: token.at, to: token.after, character: NO_BREAK });
      continue;
    }
    // An escape that is not a space is a character: `\%` is a per cent sign and
    // `\\` is a line break, and neither is drawn as blank.
    if (token.kind !== Kind.Escape) continue;
    const width = SPACES[token.character];
    if (width === undefined) continue;
    found.push({ from: token.at, to: token.after, character: width });
  }

  return found;
}

/** What a tie draws as: a space the line will not break at. */
const NO_BREAK = "\u00a0";

/**
 * The commands a template defines to carry the document's own metadata.
 *
 * A title page writes `\thetitle`, never the title: the preamble `\let`s it to
 * `\@title`, and a template with a subtitle builds `\thesubtitle` out of a
 * `\newcommand`. These are the handful every template defines, and resolving
 * them is what makes a title page read as a title page.
 */
export const METADATA_COMMANDS = new Set([
  "thetitle",
  "theauthor",
  "thedate",
  "thesubtitle",
  "thereviewer",
]);

/** Every use of one of them in the text. */
export function metadataUses(text: string): Silent[] {
  const found: Silent[] = [];

  for (const token of tokensIn(text)) {
    if (token.kind !== Kind.Command) continue;
    if (!METADATA_COMMANDS.has(token.name)) continue;
    found.push({ command: token.name, from: token.at, to: token.after });
  }

  return found;
}

/** A list's optional argument, which is styling rather than content. */
export interface ListOptions {
  from: number;
  to: number;
  /** The `label=` value, when the list sets its own markers. */
  label: string | null;
  /** The `start=` value, when the list does not start at one. */
  start: number | null;
}

/**
 * Read the `[...]` after a list's `\begin`.
 *
 * `enumitem` options are how a real document controls its lists — `[nosep]`
 * appears 36 times in the thesis this was built against — and every one of
 * them is a layout instruction, so none of them belongs on screen. The two
 * that change what the *reader* sees are kept: the marker and where it starts.
 */
export function listOptions(
  text: string,
  bodyFrom: number,
): ListOptions | null {
  let cursor = bodyFrom;
  while (cursor < text.length && /\s/.test(text[cursor] ?? "")) cursor += 1;
  if (text[cursor] !== "[") return null;

  const close = text.indexOf("]", cursor);
  if (close === -1) return null;

  const options = text.slice(cursor + 1, close);
  const label = /(?:^|,)\s*label\s*=\s*([^,\]]*)/.exec(options);
  const start = /(?:^|,)\s*start\s*=\s*(\d+)/.exec(options);

  return {
    from: cursor,
    to: close + 1,
    label: label ? label[1]!.trim() : null,
    start: start ? Number(start[1]) : null,
  };
}

/**
 * The marker an `enumitem` label produces for an item.
 *
 * `label=\alph*)` gives `a)`, `b)`, `c)`. The star is where the counter goes,
 * so everything around it is literal — which is why this substitutes rather
 * than matching a fixed set of shapes.
 */
export function labelledMarker(label: string, index: number): string | null {
  const counter = /\\(alph|Alph|arabic|roman|Roman)\*/.exec(label);
  if (!counter) return null;

  const value = (() => {
    switch (counter[1]) {
      case "alph":
        return String.fromCharCode(96 + ((index - 1) % 26) + 1);
      case "Alph":
        return String.fromCharCode(64 + ((index - 1) % 26) + 1);
      case "roman":
        return romanNumeral(index).toLowerCase();
      case "Roman":
        return romanNumeral(index);
      default:
        return String(index);
    }
  })();

  return label.replace(counter[0], value).trim();
}

/** Roman numerals, for list markers that ask for them. */
function romanNumeral(value: number): string {
  const parts: [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let left = value;
  let out = "";
  for (const [amount, numeral] of parts) {
    while (left >= amount) {
      out += numeral;
      left -= amount;
    }
  }
  return out;
}

/** The document languages whose words for references this knows. */
export type ReferenceLanguage = "de" | "en";

/** What `cleveref` prints for each kind of target: singular and plural. */
const REFERENCE_WORDS: Record<
  ReferenceLanguage,
  Record<string, readonly [string, string]>
> = {
  de: {
    part: ["Teil", "Teile"],
    chapter: ["Kapitel", "Kapitel"],
    section: ["Abschnitt", "Abschnitte"],
    paragraph: ["Absatz", "Absätze"],
    appendix: ["Anhang", "Anhänge"],
    figure: ["Abbildung", "Abbildungen"],
    table: ["Tabelle", "Tabellen"],
    equation: ["Gleichung", "Gleichungen"],
  },
  en: {
    part: ["part", "parts"],
    chapter: ["chapter", "chapters"],
    section: ["section", "sections"],
    paragraph: ["paragraph", "paragraphs"],
    appendix: ["appendix", "appendices"],
    figure: ["figure", "figures"],
    table: ["table", "tables"],
    equation: ["equation", "equations"],
  },
};

/** How `cleveref` joins a list in each language: between, and before the last. */
export const REFERENCE_CONJUNCTIONS: Record<
  ReferenceLanguage,
  { between: string; last: string; pair: string; range: string }
> = {
  de: { between: ", ", last: " und ", pair: " und ", range: " bis " },
  en: { between: ", ", last: " and ", pair: " and ", range: " to " },
};

/**
 * Whether two numbers follow one another, as `cleveref` judges it when it
 * shortens "2, 3, 4" to "2 bis 4": the same prefix, and the last place one
 * more — in digits, Roman numerals or letters.
 */
export function follows(before: string, after: string): boolean {
  const split = (value: string): [string, number] | null => {
    const at = value.lastIndexOf(".");
    const prefix = value.slice(0, at + 1);
    const last = value.slice(at + 1);
    if (/^\d+$/.test(last)) return [prefix, Number(last)];
    if (/^[IVXLCDM]+$/.test(last)) return [`${prefix}roman:`, fromRoman(last)];
    if (/^[A-Z]$/.test(last))
      return [`${prefix}letter:`, last.charCodeAt(0) - 64];
    return null;
  };
  const a = split(before);
  const b = split(after);
  return !!a && !!b && a[0] === b[0] && b[1] === a[1] + 1;
}

/** The value of a Roman numeral. */
function fromRoman(numeral: string): number {
  const values: Record<string, number> = {
    I: 1,
    V: 5,
    X: 10,
    L: 50,
    C: 100,
    D: 500,
    M: 1000,
  };
  let total = 0;
  for (let i = 0; i < numeral.length; i += 1) {
    const value = values[numeral[i]!] ?? 0;
    const next = values[numeral[i + 1] ?? ""] ?? 0;
    total += value < next ? -value : value;
  }
  return total;
}

/** What the references in a document call things, read from its preamble. */
export interface ReferenceNames {
  /** The document's language, where it says; null when it does not. */
  language: ReferenceLanguage | null;
  /**
   * The document's own words, by counter: `\crefname{hypothesis}{Hypothese}{Hypothesen}`.
   */
  own: Map<string, readonly [string, string]>;
}

/** The language a name in `babel`'s or `cleveref`'s options stands for. */
function languageOf(option: string): ReferenceLanguage | null {
  if (/^(n?german|austrian|naustrian|swissgerman|nswissgerman)$/.test(option))
    return "de";
  if (
    /^(english|british|american|usenglish|ukenglish|australian|canadian|newzealand)$/i.test(
      option,
    )
  )
    return "en";
  return null;
}

/**
 * The words a document's references print, as `cleveref` would choose them.
 *
 * The language is the document's, not the interface's: a German thesis edited
 * in an English interface still prints "Kapitel 2". `cleveref`'s own option
 * decides it where given; otherwise `babel`'s, where the last language named is
 * the main one.
 */
export function referenceNames(text: string): ReferenceNames {
  const preamble = text.slice(0, Math.min(text.length, 65536));
  const options = (pkg: string): string[] => {
    const found = new RegExp(
      `\\\\usepackage\\s*\\[([^\\]]*)\\]\\s*\\{[^}]*\\b${pkg}\\b[^}]*\\}`,
    ).exec(preamble);
    return found ? found[1]!.split(",").map((option) => option.trim()) : [];
  };
  const pick = (list: string[]): ReferenceLanguage | null => {
    let language: ReferenceLanguage | null = null;
    for (const option of list) language = languageOf(option) ?? language;
    return language;
  };

  const own = new Map<string, readonly [string, string]>();
  for (const match of text.matchAll(
    /\\crefname\s*\{([^}]*)\}\s*\{([^}]*)\}\s*\{([^}]*)\}/g,
  )) {
    own.set(match[1]!.trim(), [match[2]!.trim(), match[3]!.trim()]);
  }

  return {
    language:
      pick(options("cleveref")) ??
      pick(options("babel")) ??
      pick(options("polyglossia")),
    own,
  };
}

/**
 * What a reference calls its target, singular and plural, in the document's
 * words — or null when the document's language is not known, and the
 * interface's words are the best there is.
 */
export function referenceWord(
  target: Target,
  names: ReferenceNames,
): readonly [string, string] | null {
  // A statement the document declared names itself; its plural is whatever
  // `\crefname` gave alongside the same singular.
  if (target.name) {
    for (const words of names.own.values()) {
      if (words[0] === target.name) return words;
    }
    return [target.name, target.name];
  }
  const counter =
    target.kind === "heading"
      ? headingCounter(target.heading)
      : target.kind === "unknown"
        ? null
        : target.kind;
  if (!counter) return null;
  const own = names.own.get(counter);
  if (own) return own;
  return names.language
    ? (REFERENCE_WORDS[names.language][counter] ?? null)
    : null;
}

/** The counter a heading command steps, by `cleveref`'s name for it. */
function headingCounter(command: string | undefined): string | null {
  switch (command) {
    case "appendix":
      return "appendix";
    case "part":
      return "part";
    case "chapter":
      return "chapter";
    case "section":
    case "subsection":
    case "subsubsection":
      return "section";
    case "paragraph":
    case "subparagraph":
      return "paragraph";
    default:
      return command ? "section" : null;
  }
}

/**
 * The quotation marks a document's language uses.
 *
 * `csquotes` picks these from `babel`, which is why the language is read from
 * the preamble rather than being a setting: a German document quotes „like
 * this“ and an English one “like this”, and getting it from the document means
 * the author never has to say so twice.
 */
export function quotationMarks(text: string): { open: string; close: string } {
  const preamble = text.slice(0, Math.min(text.length, 65536));
  if (/\\usepackage\s*\[[^\]]*\b(ngerman|german|austrian)\b/.test(preamble)) {
    return { open: "„", close: "“" };
  }
  if (/\\usepackage\s*\[[^\]]*\b(french|francais)\b/.test(preamble)) {
    return { open: "« ", close: " »" };
  }
  return { open: "“", close: "”" };
}

/**
 * Explicit line breaks.
 *
 * `\\` ends a line inside a paragraph, optionally with a length after it —
 * `\\[1em]` — and `\newline` is the same thing spelled out. Both are markup
 * standing for something a reader can see happening, which is why the view
 * draws the break rather than the marks.
 */
export function lineBreaks(text: string): Silent[] {
  const found: Silent[] = [];

  for (const token of tokensIn(text)) {
    const explicit =
      (token.kind === Kind.Escape && token.character === BACKSLASH) ||
      (token.kind === Kind.Command &&
        (token.name === "newline" || token.name === "linebreak"));
    if (!explicit) continue;

    // The optional length goes with it: `\\[1em]` is one instruction.
    let end = token.after;
    if (text[end] === "*") end += 1;
    if (text[end] === "[") {
      const close = text.indexOf("]", end);
      if (close !== -1) end = close + 1;
    }

    found.push({ command: "linebreak", from: token.at, to: end });
  }

  return found;
}

const BACKSLASH = String.fromCharCode(92);

/** Every setting command, covering the arguments it takes. */
export function settingCommands(text: string): Silent[] {
  const found: Silent[] = [];

  for (const token of tokensIn(text)) {
    if (token.kind !== Kind.Command) continue;
    const rendering = renderingOf(token.name);
    if (rendering?.kind !== "setting") continue;
    const braces = rendering.braces;

    let cursor = token.after;
    let taken = 0;
    while (taken < braces && text[cursor] === "{") {
      const end = matchBrace(text, cursor);
      if (end === null) break;
      cursor = end;
      taken += 1;
    }
    if (taken < braces) continue;

    found.push({ command: token.name, from: token.at, to: cursor });
  }

  return found;
}

/** Where a silent command sits. */
export interface Silent {
  command: string;
  from: number;
  to: number;
}

/** Every silent command in the text. */
export function silentCommands(text: string): Silent[] {
  const found: Silent[] = [];

  for (const token of tokensIn(text)) {
    if (token.kind !== Kind.Command) continue;
    if (renderingOf(token.name)?.kind !== "silent") continue;
    found.push({ command: token.name, from: token.at, to: token.after });
  }

  return found;
}

/**
 * How wide a graphic is drawn, as a CSS length.
 *
 * `width=0.5	extwidth` is half the measure, and the measure is a thing the
 * page view knows: the sheet minus its margins. So it becomes `50%`, which is
 * half of whatever the content box turns out to be — the sheet in the page
 * view, the pane without one — and is right in both.
 *
 * An absolute length becomes `em` rather than `px` so that it grows with the
 * magnification, which is how the rest of the page is scaled.
 *
 * This used to be skipped on the grounds that the editor is not typesetting.
 * That was wrong in the one place it mattered: a title page whose logo is set
 * to half the text width and drawn at the file's natural size instead is a
 * title page that does not fit on its own sheet, and everything after it then
 * starts on the wrong page.
 */
export function graphicWidth(options: string): string | null {
  const relative = /width\s*=\s*(-?[\d.]*)\s*\\(?:text|line|column)width/.exec(
    options,
  );
  if (relative) {
    const fraction = relative[1] === "" ? 1 : Number(relative[1]);
    if (!Number.isFinite(fraction) || fraction <= 0) return null;
    return `${Math.min(100, fraction * 100)}%`;
  }

  const absolute = /width\s*=\s*(-?[\d.]+)\s*(cm|mm|in|pt|em|ex|bp|pc)/.exec(
    options,
  );
  if (!absolute) return null;
  const value = Number(absolute[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  // One em is about 12pt at a document's usual size.
  const POINTS_PER_EM = 12;
  const points: Record<string, number> = {
    pt: 1,
    bp: 1.00375,
    pc: 12,
    mm: 2.845,
    cm: 28.45,
    in: 72.27,
    em: POINTS_PER_EM,
    ex: POINTS_PER_EM / 2,
  };
  const ems = (value * (points[absolute[2]!] ?? 1)) / POINTS_PER_EM;
  return `${Math.round(ems * 100) / 100}em`;
}

/**
 * Whether an `\includegraphics` names a file, which, and how wide.
 */
export function includedGraphics(
  text: string,
): { from: number; to: number; path: string; width: string | null }[] {
  const found: {
    from: number;
    to: number;
    path: string;
    width: string | null;
  }[] = [];
  const comments = commentRanges(text);

  for (const match of text.matchAll(
    /\\includegraphics\s*(?:\[([^\]]*)\])?\s*\{/g,
  )) {
    const at = match.index;
    // A binary search, not a scan: a document with many comments and many
    // figures would otherwise cost the product of the two.
    if (within(comments, at)) continue;
    const open = at + match[0].length - 1;
    const end = matchBrace(text, open);
    if (end === null) continue;
    found.push({
      from: at,
      to: end,
      path: text.slice(open + 1, end - 1).trim(),
      width: graphicWidth(match[1] ?? ""),
    });
  }

  return found;
}
