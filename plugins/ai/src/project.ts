/**
 * Every AI sentence in the whole paper, not only the file in the editor
 * (ADR-0037 §4): which file and section it is in, what it cites, and how well
 * its highlight says the source supports it.
 *
 * Pure functions plus one reader. The reader follows `\input` / `\include`
 * from the project's entry document, the way LaTeX would, so a sentence in a
 * chapter file shows up as surely as one in `main.tex`.
 */

import { marks, normalise, type Mark } from "./marks";

/** How well a highlight backs its sentence, from the highlight's comment. */
export type Support = "direct" | "partial" | "none";

/** A mark, placed in the paper. */
export interface PaperMark extends Mark {
  /** Project-relative file the mark is in; `null` if it could not be told. */
  file: string | null;
  /** One-based line in that file (or in the editor buffer, when joined). */
  line: number;
  /** Title of the nearest `\section` / `\subsection` above it, if any. */
  section: string | null;
  /** Citation keys of the `\cite`s inside the sentence. */
  cites: string[];
  /** Whether the offsets are offsets into the editor buffer as it is now. */
  inEditor: boolean;
}

/** One file of the paper, as read. */
export interface PaperFile {
  path: string;
  text: string;
}

/** Most files followed from the entry, so a cycle or a huge tree stops. */
const MAX_FILES = 200;

/**
 * Support level from a highlight comment.
 *
 * The agreed comment format is the claim on line one, then
 * `<SHORT>: <direct|partial|none> — <use in this paper>`. Older highlights
 * carried it in a header (`[AI · partial · …]`), which is recognised too, so a
 * library from before the change still filters.
 */
export function supportOf(comment: string | null | undefined): Support | null {
  if (!comment) return null;
  const lines = comment.split(/\r?\n/);
  for (const line of lines.slice(1).concat(lines[0] ?? "")) {
    const level = /^\s*[^:\n]{1,40}:\s*(direct|partial|none)\s*(?:[—–-]|$)/i.exec(line);
    if (level) return level[1]!.toLowerCase() as Support;
  }
  const header = /\[AI\s*·\s*(direct|partial|none)\b/i.exec(comment);
  return header ? (header[1]!.toLowerCase() as Support) : null;
}

/** The weakest of several highlights' support: a sentence is as strong as its weakest source. */
export function weakest(levels: (Support | null)[]): Support | null {
  const known = levels.filter((level): level is Support => level !== null);
  if (known.includes("none")) return "none";
  if (known.includes("partial")) return "partial";
  return known.length ? "direct" : null;
}

/** The claim and the use line of a comment, split for display. */
export function splitComment(comment: string): { claim: string; use: string | null } {
  const [first, ...rest] = comment.split(/\r?\n/);
  const second = rest.join(" ").trim();
  return { claim: (first ?? "").trim(), use: second || null };
}

/** Citation keys of every `\cite…{…}` in a piece of LaTeX. */
export function citesIn(body: string): string[] {
  const keys: string[] = [];
  for (const match of body.matchAll(
    /\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^}]*)\}/g,
  )) {
    for (const key of match[1]!.split(",")) {
      const trimmed = key.trim();
      if (trimmed && !keys.includes(trimmed)) keys.push(trimmed);
    }
  }
  return keys;
}

/** Title of the nearest sectioning command above an offset. */
export function sectionAt(text: string, offset: number): string | null {
  const before = text.slice(0, offset);
  let found: string | null = null;
  for (const match of before.matchAll(
    /^[^%\n]*\\(?:chapter|section|subsection)\*?\s*(?:\[[^\]]*\])?\{([^}]*)\}/gm,
  )) {
    found = match[1]!.trim();
  }
  return found;
}

/** One-based line of an offset. */
function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text[i] === "\n") line++;
  return line;
}

/** Files a document pulls in, in order, with comments ignored. */
export function includesIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(
    /^[^%\n]*?\\(?:input|include|subfile)\s*\{([^}]+)\}/gm,
  )) {
    found.push(match[1]!.trim());
  }
  return found;
}

/**
 * Where an `\input{name}` points, from a folder (`""` for the project root,
 * else ending in `/`): normalised, with `.tex` added when it has no extension.
 */
export function resolveInclude(name: string, folder: string): string {
  const withExt = /\.[a-z]+$/i.test(name) ? name : `${name}.tex`;
  const parts: string[] = [];
  for (const segment of `${folder}${withExt}`.split("/")) {
    if (segment === "..") parts.pop();
    else if (segment !== "." && segment !== "") parts.push(segment);
  }
  return parts.join("/");
}

/** The folder a project-relative path is in, `""` or ending in `/`. */
function folderOf(path: string): string {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
}

/**
 * Read the paper: the entry and every file it includes, depth-first in the
 * order LaTeX reads them. A file that cannot be read is skipped, not fatal —
 * a missing chapter should not hide the AI sentences in the others.
 */
export async function readPaper(
  entry: string,
  read: (path: string) => Promise<string>,
): Promise<PaperFile[]> {
  const files: PaperFile[] = [];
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
      // Relative to the entry's folder (how LaTeX resolves it), then to the
      // including file's folder (how some editors and subfiles do).
      const candidates = [resolveInclude(name, entryDir), resolveInclude(name, folderOf(path))];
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

/** Place a mark found in `text` (a file's or the buffer's). */
function place(mark: Mark, text: string, file: string | null, inEditor: boolean): PaperMark {
  return {
    ...mark,
    file,
    line: lineAt(text, mark.from),
    section: sectionAt(text, mark.from),
    cites: citesIn(mark.body),
    inEditor,
  };
}

/** Identity of a mark that survives offsets moving: kind, keys and text. */
export function identity(mark: Pick<Mark, "kind" | "keys" | "body">): string {
  return `${mark.kind}|${mark.keys.join(",")}|${normalise(mark.body)}`;
}

/**
 * Every mark in the paper, in reading order.
 *
 * The editor buffer is the truth for whatever it holds — the current file, or
 * every file when the document is edited joined — because it may have unsaved
 * changes. Marks in other files come from disk and carry `inEditor: false`; to
 * act on one, the tab opens its file first.
 */
export function paperMarks(
  files: PaperFile[],
  editor: { text: string; file: string | null; joined: boolean } | null,
): PaperMark[] {
  const fromEditor: PaperMark[] = [];
  if (editor) {
    for (const mark of marks(editor.text)) {
      let file = editor.joined ? null : editor.file;
      let line = 0;
      let section: string | null = null;
      if (editor.joined) {
        // Which file a joined mark lives in: the one whose text has it.
        const id = identity(mark);
        for (const candidate of files) {
          const match = marks(candidate.text).find((m) => identity(m) === id);
          if (match) {
            file = candidate.path;
            line = lineAt(candidate.text, match.from);
            section = sectionAt(candidate.text, match.from);
            break;
          }
        }
      }
      const placed = place(mark, editor.text, file, true);
      if (line) placed.line = line;
      placed.section = sectionAt(editor.text, mark.from) ?? section;
      fromEditor.push(placed);
    }
  }
  const inEditor = new Set(fromEditor.map(identity));
  const ordered: PaperMark[] = [];
  for (const file of files) {
    if (editor && !editor.joined && file.path === editor.file) {
      ordered.push(...fromEditor);
      continue;
    }
    for (const mark of marks(file.text)) {
      if (editor?.joined && inEditor.has(identity(mark))) continue;
      ordered.push(place(mark, file.text, file.path, false));
    }
  }
  if (editor && (editor.joined || !files.some((file) => file.path === editor.file))) {
    // Joined: the buffer is the document, in reading order already. Or the
    // file in the editor is not part of the paper (a draft beside it): its
    // marks still count, listed first.
    return [...fromEditor, ...ordered];
  }
  return ordered;
}
