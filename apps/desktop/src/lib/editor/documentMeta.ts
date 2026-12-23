/**
 * What the document is — title, authors, date, language — read from the whole
 * project, not only the file in the editor.
 *
 * A real paper rarely says it in one place: `main.tex` has
 * `\title{\papertitle}`, the macro is defined in `paper_metadata.tex`, the
 * authors are `\author[a,b]{…}` lines in an `\input{authors}`, and the
 * language is polyglossia's. This follows the entry and its `\input`s,
 * resolves a macro in a field, joins several authors, and reads babel and
 * polyglossia. What the LaTeX does not say anywhere may come from the
 * `[document]` table of `yaz.toml`, which another tool can keep current
 * without rewriting anybody's preamble.
 *
 * Read on demand from text yaz already holds; nothing here touches the disk.
 */

import { matchBrace, plainText } from "./structure";

/** One file of the project, as read. */
export interface ProjectFile {
  path: string;
  text: string;
}

/** `[document]` from `yaz.toml`. */
export interface DocumentFallback {
  title?: string | undefined;
  authors?: string[] | undefined;
  date?: string | undefined;
  language?: string | undefined;
}

/** Where a value came from, which decides whether the ribbon may edit it. */
export type MetaSource =
  /** A literal command in this file: editable where the file is open. */
  | { kind: "literal"; file: string | null }
  /** A macro in the command, defined in a file. */
  | { kind: "macro"; file: string | null; definedIn: string | null }
  /** Several `\author` commands joined. */
  | { kind: "several"; file: string | null }
  /** `yaz.toml`'s `[document]`. */
  | { kind: "settings" }
  /** Nowhere. */
  | { kind: "none" };

export interface MetaField {
  value: string;
  source: MetaSource;
}

export interface DocumentMeta {
  title: MetaField;
  author: MetaField;
  date: MetaField;
  language: MetaField;
}

const MAX_FILES = 200;

/** Whether an offset is in a `%` comment. */
function commented(text: string, at: number): boolean {
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  return /(^|[^\\])%/.test(text.slice(lineStart, at));
}

/** Files a document pulls in, in order, comments ignored. */
export function includesIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(
    /^[^%\n]*?\\(?:input|include|subfile)\s*\{([^}]+)\}/gm,
  )) {
    found.push(match[1]!.trim());
  }
  return found;
}

/** An `\input{name}` from a folder (`""` or ending in `/`), with `.tex` added. */
export function resolveInclude(name: string, folder: string): string {
  const withExt = /\.[a-z]+$/i.test(name) ? name : `${name}.tex`;
  const parts: string[] = [];
  for (const segment of `${folder}${withExt}`.split("/")) {
    if (segment === "..") parts.pop();
    else if (segment !== "." && segment !== "") parts.push(segment);
  }
  return parts.join("/");
}

function folderOf(path: string): string {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
}

/**
 * The entry and every file it includes, in the order LaTeX reads them. A file
 * that cannot be read is skipped: a missing chapter must not hide the title.
 */
export async function readProject(
  entry: string,
  read: (path: string) => Promise<string>,
): Promise<ProjectFile[]> {
  const files: ProjectFile[] = [];
  const seen = new Set<string>();
  const entryDir = folderOf(entry);
  async function visit(path: string): Promise<void> {
    if (seen.has(path) || files.length >= MAX_FILES) return;
    seen.add(path);
    let text: string;
    try {
      text = await read(path);
    } catch {
      return;
    }
    files.push({ path, text });
    for (const name of includesIn(text)) {
      const candidates = [
        resolveInclude(name, entryDir),
        resolveInclude(name, folderOf(path)),
      ];
      for (const candidate of [...new Set(candidates)]) {
        const before = files.length;
        await visit(candidate);
        if (files.length > before) break;
      }
    }
  }
  await visit(entry);
  return files;
}

/** One `\command[opt]{arg}`, wherever it is not commented out. */
interface Found {
  arg: string;
  at: number;
}

function commands(text: string, name: string): Found[] {
  const found: Found[] = [];
  const pattern = new RegExp(String.raw`\\${name}(?![a-zA-Z@])\s*`, "g");
  for (const match of text.matchAll(pattern)) {
    if (commented(text, match.index)) continue;
    let open = match.index + match[0].length;
    if (text[open] === "[") {
      const close = text.indexOf("]", open);
      if (close < 0) continue;
      open = close + 1;
      while (text[open] === " ") open++;
    }
    if (text[open] !== "{") continue;
    const end = matchBrace(text, open);
    if (end === null) continue;
    found.push({ arg: text.slice(open + 1, end - 1), at: match.index });
  }
  return found;
}

/** `\newcommand`, `\renewcommand`, `\providecommand` and `\def` without parameters. */
export function macroDefinitions(text: string): Map<string, string> {
  const found = new Map<string, string>();
  const pattern =
    /\\(?:(?:re|provide)?newcommand\*?\s*(?:\{\s*\\([a-zA-Z@]+)\s*\}|\\([a-zA-Z@]+))|def\s*\\([a-zA-Z@]+))\s*/g;
  for (const match of text.matchAll(pattern)) {
    if (commented(text, match.index)) continue;
    const name = match[1] ?? match[2] ?? match[3]!;
    const open = match.index + match[0].length;
    // A macro with parameters is not a value.
    if (text[open] !== "{") continue;
    const end = matchBrace(text, open);
    if (end === null) continue;
    if (!found.has(name)) found.set(name, text.slice(open + 1, end - 1));
  }
  return found;
}

/** Replace defined macros by their bodies, a few levels deep. */
export function expandMacros(
  value: string,
  macros: Map<string, string>,
): string {
  let out = value;
  for (let depth = 0; depth < 5; depth++) {
    const next = out.replace(
      /\\([a-zA-Z@]+)(?![a-zA-Z@])\s?/g,
      (whole, name: string) => (macros.has(name) ? macros.get(name)! : whole),
    );
    if (next === out) break;
    out = next;
  }
  return out;
}

/** Polyglossia's names, as the babel names yaz offers. */
const POLYGLOSSIA: Record<string, string> = {
  english: "english",
  german: "ngerman",
  ngerman: "ngerman",
  french: "french",
  spanish: "spanish",
  italian: "italian",
};

/** A language name from anywhere, as babel names it. */
export function babelName(name: string): string {
  const key = name.trim().toLowerCase();
  return POLYGLOSSIA[key] ?? key;
}

/** The language a text sets: babel's last option, or polyglossia's default. */
export function languageIn(text: string): string {
  for (const match of text.matchAll(
    /\\usepackage\s*\[([^\]]*)\]\s*\{([^}]*)\}/g,
  )) {
    if (commented(text, match.index)) continue;
    const packages = match[2]!.split(",").map((p) => p.trim());
    if (!packages.includes("babel")) continue;
    const options = match[1]!
      .split(",")
      .map((o) => o.trim())
      .filter((o) => o && !o.includes("="));
    const last = options.at(-1);
    if (last) return babelName(last);
  }
  for (const match of text.matchAll(
    /\\set(?:default|main)language\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g,
  )) {
    if (commented(text, match.index)) continue;
    return babelName(match[1]!);
  }
  return "";
}

const ACCENTS: Record<string, string> = {
  '"': "\u0308",
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  "~": "\u0303",
  "=": "\u0304",
  ".": "\u0307",
  c: "\u0327",
  v: "\u030c",
  u: "\u0306",
  H: "\u030b",
};

/** `J\"urgen`, `{\"u}`, `\'{e}` and `\ss` as the letters they print. */
export function decodeAccents(text: string): string {
  return text
    .replace(
      /\\(ss|o|O|ae|AE|l|L)(?![a-zA-Z])\s?/g,
      (_whole, name: string) =>
        ({ ss: "ß", o: "ø", O: "Ø", ae: "æ", AE: "Æ", l: "ł", L: "Ł" })[name] ??
        name,
    )
    .replace(
      /\{?\\(["'`^~=.]|[cvuH](?=[\s{]))\s*\{?\\?([a-zA-Z])\}?\}?/g,
      (_whole, accent: string, letter: string) =>
        (letter === "i" ? "i" : letter) + ACCENTS[accent]!,
    )
    .normalize("NFC");
}

/** Which file defines a macro. */
function definer(files: ProjectFile[], name: string): string | null {
  for (const file of files) {
    if (file.path && macroDefinitions(file.text).has(name)) return file.path;
  }
  return null;
}

function textField(
  files: ProjectFile[],
  macros: Map<string, string>,
  name: string,
  plain: boolean,
): MetaField | null {
  for (const file of files) {
    const found = commands(file.text, name);
    const first = found[0];
    if (!first) continue;
    const macro = /\\([a-zA-Z@]+)/.exec(first.arg);
    const usesMacro = macro !== null && macros.has(macro[1]!);
    const raw = expandMacros(first.arg, macros);
    const value = plain
      ? plainText(decodeAccents(raw)).replace(/\s+/g, " ").trim()
      : raw.trim();
    return {
      value,
      source: usesMacro
        ? {
            kind: "macro",
            file: file.path,
            definedIn: definer(files, macro![1]!),
          }
        : { kind: "literal", file: file.path },
    };
  }
  return null;
}

function authorField(
  files: ProjectFile[],
  macros: Map<string, string>,
): MetaField | null {
  const names: string[] = [];
  let first: string | null = null;
  let usesMacro = false;
  for (const file of files) {
    for (const found of commands(file.text, "author")) {
      if (file.path) first ??= file.path;
      if (/\\[a-zA-Z@]+/.test(found.arg))
        usesMacro ||= [...found.arg.matchAll(/\\([a-zA-Z@]+)/g)].some((m) =>
          macros.has(m[1]!),
        );
      // `\and` separates authors inside one `\author`, as article writes them.
      const expanded = expandMacros(found.arg, macros);
      for (const part of expanded.split(/\\and(?![a-zA-Z])/)) {
        const name = plainText(
          decodeAccents(part).replace(
            /\\(?:thanks|footnote|corref|fnref|ead)\s*(?:\[[^\]]*\])?\{[^{}]*\}/g,
            "",
          ),
        )
          .replace(/\s+/g, " ")
          .trim();
        if (name && !names.includes(name)) names.push(name);
      }
    }
  }
  if (names.length === 0) return null;
  return {
    value: names.join(", "),
    source:
      names.length > 1
        ? { kind: "several", file: first }
        : usesMacro
          ? { kind: "macro", file: first, definedIn: null }
          : { kind: "literal", file: first },
  };
}

/**
 * The document's title, authors, date and language.
 *
 * `files` is the project in reading order, with the file in the editor
 * already replaced by the buffer, so unsaved typing counts.
 */
export function documentMeta(
  files: ProjectFile[],
  fallback: DocumentFallback | null,
): DocumentMeta {
  const macros = new Map<string, string>();
  for (const file of files) {
    for (const [name, body] of macroDefinitions(file.text)) {
      if (!macros.has(name)) macros.set(name, body);
    }
  }
  const settings = (value: string | undefined): MetaField =>
    value?.trim()
      ? { value: value.trim(), source: { kind: "settings" } }
      : { value: "", source: { kind: "none" } };

  let language: MetaField | null = null;
  for (const file of files) {
    const found = languageIn(file.text);
    if (found) {
      language = { value: found, source: { kind: "literal", file: file.path } };
      break;
    }
  }

  return {
    title: textField(files, macros, "title", true) ?? settings(fallback?.title),
    author:
      authorField(files, macros) ??
      settings(fallback?.authors?.filter((a) => a.trim()).join(", ")),
    date: textField(files, macros, "date", false) ?? settings(fallback?.date),
    language:
      language ??
      (fallback?.language
        ? { value: babelName(fallback.language), source: { kind: "settings" } }
        : { value: "", source: { kind: "none" } }),
  };
}

/**
 * The project as LaTeX reads it, with the editor's text in place of what is
 * on disk. Joined, the buffer is every file at once, and goes first.
 */
export function withBuffer(
  files: ProjectFile[],
  buffer: { text: string; file: string | null; joined: boolean },
): ProjectFile[] {
  // Joined, the buffer is every file at once and is no one file: it goes
  // first, so unsaved typing wins, under no name, so a hint names the file on
  // disk instead.
  if (buffer.joined) return [{ path: "", text: buffer.text }, ...files];
  let replaced = false;
  const out = files.map((file) => {
    if (file.path !== buffer.file) return file;
    replaced = true;
    return { path: file.path, text: buffer.text };
  });
  return replaced
    ? out
    : [{ path: buffer.file ?? "", text: buffer.text }, ...out];
}

/** Whether the ribbon may write a field into the open buffer. */
export function editableHere(
  source: MetaSource,
  file: string | null,
  joined: boolean,
): boolean {
  if (source.kind === "none") return true;
  if (source.kind !== "literal") return false;
  return joined || source.file === file;
}
