/**
 * Reviewing: suggested changes and comments, kept in the source (ADR-0040).
 *
 * # The marks are the `changes` package's
 *
 * A suggestion is `\added[id=MB]{…}`, `\deleted[id=MB]{…}` or
 * `\replaced[id=MB]{new}{old}`; a comment is `\highlight[id=MB,comment={…}]{…}`
 * on the words it is about, or a bare `\comment[id=MB]{…}` — which is also how
 * a reply is written, directly after what it answers. A co-author without yaz
 * compiles them with `\usepackage{changes}` and sees them in the margin, Git
 * versions them with the text, and nothing about a review lives anywhere but
 * in the `.tex` (ADR-0004).
 *
 * # Suggesting is a transaction filter
 *
 * With suggesting on, what the author types is rewritten before it reaches the
 * document: an insertion becomes `\added`, a deletion `\deleted`, typing over
 * a selection `\replaced`. Typing next to one's own suggestion grows it rather
 * than starting another. It is pure and runs in the editor, so the keystroke
 * path has no IPC on it (ADR-0015).
 *
 * # Accepting is an edit
 *
 * Anyone may accept or reject anyone's suggestion: accepting `\added{x}` leaves
 * `x`, rejecting it leaves nothing, and the reverse for `\deleted`. A comment
 * is resolved by removing it, with its replies.
 */

import {
  EditorSelection,
  EditorState,
  Facet,
  StateField,
  Transaction,
} from "@codemirror/state";
import type { ChangeSpec, Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  showTooltip,
  WidgetType,
} from "@codemirror/view";
import type { DecorationSet, Tooltip } from "@codemirror/view";

import { t } from "../i18n";
import { presenceColours, presenceVariable } from "../collab/colours";
import { richTextEnabled } from "./richText";
import { braceCommands, matchBrace } from "./structure";

/** What a review mark is. */
export type ReviewKind =
  "added" | "deleted" | "replaced" | "highlight" | "comment";

/** The commands, in the order they are looked for. */
const COMMANDS: readonly ReviewKind[] = [
  "added",
  "deleted",
  "replaced",
  "highlight",
  "comment",
];

/**
 * A paper's own comment macro, `\kommentar[date]{Name}{text}` of the paper folder
 * standard: read as a comment by that person. It is only read, never written:
 * a comment made here is the `changes` package's.
 */
const NAMED_COMMENT = "kommentar";

/** One mark in the source. Offsets are into the text it was read from. */
export interface ReviewItem {
  kind: ReviewKind;
  /** The backslash. */
  from: number;
  /** Just past the last closing brace. */
  to: number;
  /** The first argument: added, deleted, the new text, the highlighted words, a comment's text. */
  argFrom: number;
  argTo: number;
  /** The second argument of `\replaced`, the old text. */
  oldFrom: number | null;
  oldTo: number | null;
  /** `id=` of the optional argument, or `null` for the package's anonymous author. */
  author: string | null;
  /** A `\highlight`'s `comment=`, or a `\comment`'s text; unescaped for display. */
  note: string | null;
  /** When it was written, as the source says it; only a paper's own comment macro carries one. */
  date?: string;
}

/** A comment and the replies written directly after it. */
export interface ReviewThread {
  root: ReviewItem;
  replies: ReviewItem[];
}

/** A single edit, in the coordinates of the text it was computed from. */
export interface ReviewEdit {
  from: number;
  to: number;
  insert: string;
}

/** One row of the review tab: a suggestion, or a comment thread. */
export interface ReviewRow {
  item: ReviewItem;
  thread: ReviewThread | null;
  /** The words the suggestion is about, or the highlighted words. */
  text: string;
  /** The old words of a replacement. */
  old: string | null;
}

/** The review tab's rows for a text: suggestions, and each thread once. */
export function reviewRows(text: string, items: ReviewItem[]): ReviewRow[] {
  const all = threads(text, items);
  const replies = new Set(all.flatMap((thread) => thread.replies));
  const byRoot = new Map(all.map((thread) => [thread.root, thread]));
  const rows: ReviewRow[] = [];
  for (const item of items) {
    if (replies.has(item)) continue;
    const thread = byRoot.get(item) ?? null;
    if (!thread && !isSuggestion(item)) continue;
    rows.push({
      item,
      thread,
      text:
        item.kind === "comment"
          ? ""
          : readable(text.slice(item.argFrom, item.argTo)),
      old: item.oldFrom !== null ? text.slice(item.oldFrom, item.oldTo!) : null,
    });
  }
  return rows;
}

/**
 * Words for a list: nested suggestions as though accepted, comments gone, and
 * other commands left as they are.
 */
export function readable(words: string): string {
  return words
    .replace(/\\comment(?:\[[^\]]*\])?\{[^{}]*\}/g, "")
    .replace(/\\deleted(?:\[[^\]]*\])?\{[^{}]*\}/g, "")
    .replace(/\\(?:added|highlight)(?:\[[^\]]*\])?\{([^{}]*)\}/g, "$1")
    .replace(/\\replaced(?:\[[^\]]*\])?\{([^{}]*)\}\{[^{}]*\}/g, "$1");
}

/** The colour variable of each author, the same on every page. */
export function authorColours(items: ReviewItem[]): Map<string, string> {
  const slots = presenceColours(items.map((item) => item.author ?? ""));
  const found = new Map<string, string>();
  for (const [id, slot] of slots) found.set(id, presenceVariable(slot));
  return found;
}

/** Who is reviewing: the id written into `id=` and the name it stands for. */
export interface ReviewAuthor {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// Reading

/** `key=value` pairs of an optional argument, braces around a value removed. */
export function keyValues(option: string): Map<string, string> {
  const found = new Map<string, string>();
  let depth = 0;
  let start = 0;
  const parts: string[] = [];
  for (let i = 0; i < option.length; i++) {
    const c = option[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === "," && depth === 0) {
      parts.push(option.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(option.slice(start));
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    let value = part.slice(eq + 1).trim();
    if (value.startsWith("{") && value.endsWith("}"))
      value = value.slice(1, -1);
    if (key) found.set(key, value);
  }
  return found;
}

/** Every review mark in a text, in document order. */
export function reviewItems(text: string): ReviewItem[] {
  const items: ReviewItem[] = [];
  for (const command of braceCommands(text, [...COMMANDS, NAMED_COMMENT])) {
    if (command.command === NAMED_COMMENT) {
      // The name is the first argument, the comment the second.
      if (text[command.to] !== "{") continue;
      const end = matchBrace(text, command.to);
      if (end === null) continue;
      items.push({
        kind: "comment",
        from: command.from,
        to: end,
        argFrom: command.to + 1,
        argTo: end - 1,
        oldFrom: null,
        oldTo: null,
        author: text.slice(command.argFrom, command.argTo).trim() || null,
        note: unescapeNote(text.slice(command.to + 1, end - 1)),
        ...(command.optFrom !== null && command.optTo !== null
          ? { date: text.slice(command.optFrom, command.optTo).trim() }
          : {}),
      });
      continue;
    }
    const kind = command.command as ReviewKind;
    const options =
      command.optFrom !== null && command.optTo !== null
        ? keyValues(text.slice(command.optFrom, command.optTo))
        : new Map<string, string>();
    let to = command.to;
    let oldFrom: number | null = null;
    let oldTo: number | null = null;
    if (kind === "replaced") {
      if (text[to] !== "{") continue;
      const end = matchBrace(text, to);
      if (end === null) continue;
      oldFrom = to + 1;
      oldTo = end - 1;
      to = end;
    }
    const note =
      kind === "comment"
        ? unescapeNote(text.slice(command.argFrom, command.argTo))
        : options.has("comment")
          ? unescapeNote(options.get("comment")!)
          : null;
    items.push({
      kind,
      from: command.from,
      to,
      argFrom: command.argFrom,
      argTo: command.argTo,
      oldFrom,
      oldTo,
      author: options.get("id") ?? null,
      note,
    });
  }
  // Outermost first where two start together is not possible (a command
  // starts with its backslash), so document order is start order.
  return items.sort((a, b) => a.from - b.from);
}

/**
 * Comments with their replies: a `\comment` that follows a highlight or a
 * comment with nothing but white space between is an answer to it.
 */
export function threads(text: string, items: ReviewItem[]): ReviewThread[] {
  const found: ReviewThread[] = [];
  let open: ReviewThread | null = null;
  let end = -1;
  for (const item of items) {
    const commented =
      item.kind === "comment" ||
      (item.kind === "highlight" && item.note !== null);
    if (!commented) continue;
    if (
      item.kind === "comment" &&
      open &&
      text.slice(end, item.from).trim() === ""
    ) {
      open.replies.push(item);
      end = item.to;
      continue;
    }
    open = { root: item, replies: [] };
    end = item.to;
    found.push(open);
  }
  return found;
}

/**
 * The commented mark nearest to a place in the source, counted in lines and
 * no further away than `reach`: a comment thread's first mark, or a
 * suggestion that carries a `comment=`.
 *
 * This is how a mark in the PDF's margin is traced back: SyncTeX knows the
 * line of the text beside the mark, not of the mark itself.
 */
export function commentNear(
  text: string,
  items: ReviewItem[],
  offset: number,
  reach: number,
): ReviewItem | null {
  const roots = new Map<ReviewItem, ReviewItem>();
  for (const thread of threads(text, items)) {
    roots.set(thread.root, thread.root);
    for (const reply of thread.replies) roots.set(reply, thread.root);
  }
  const lines = (a: number, b: number) => {
    let count = 0;
    for (let i = Math.min(a, b); i < Math.max(a, b); i++)
      if (text.charCodeAt(i) === 10) count++;
    return count;
  };
  // A comment is written after the words it is about, so the nearest one at
  // or after the place is the one meant; one before it only when none follows.
  let after: ReviewItem | null = null;
  let before: ReviewItem | null = null;
  let leastAfter = reach + 1;
  let leastBefore = reach + 1;
  for (const item of items) {
    if (item.note === null) continue;
    if (item.to >= offset) {
      const away = item.from <= offset ? 0 : lines(offset, item.from);
      if (away < leastAfter) {
        after = item;
        leastAfter = away;
      }
    } else {
      const away = lines(item.to, offset);
      if (away <= leastBefore) {
        before = item;
        leastBefore = away;
      }
    }
  }
  const best = after ?? before;
  return best ? (roots.get(best) ?? best) : null;
}

/** Whether an item is a suggestion (as opposed to a comment). */
export function isSuggestion(item: ReviewItem): boolean {
  return (
    item.kind === "added" || item.kind === "deleted" || item.kind === "replaced"
  );
}

/** Names from `\definechangesauthor[name={…}]{ID}`. */
export function authorsIn(text: string): Map<string, string> {
  const names = new Map<string, string>();
  const pattern = /\\definechangesauthor\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g;
  for (const match of text.matchAll(pattern)) {
    const id = match[2]!.trim();
    const name = match[1] ? keyValues(match[1]).get("name") : undefined;
    if (id) names.set(id, name?.trim() || id);
  }
  return names;
}

// ---------------------------------------------------------------------------
// Writing

/** LaTeX's special characters, escaped so a comment compiles as typed. */
export function escapeNote(note: string): string {
  return note
    .replace(/\r?\n+/g, " ")
    .replace(/\\/g, "\\textbackslash ")
    .replace(/([{}%#&$_])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde ")
    .replace(/\^/g, "\\textasciicircum ");
}

/** The reverse of `escapeNote`, for showing a comment. */
export function unescapeNote(note: string): string {
  return note
    .replace(/\\textbackslash\s?/g, "\\")
    .replace(/\\textasciitilde\s?/g, "~")
    .replace(/\\textasciicircum\s?/g, "^")
    .replace(/\\([{}%#&$_])/g, "$1")
    .trim();
}

/** The `[id=…]` an author writes, empty for nobody. */
function option(author: ReviewAuthor | null, comment?: string): string {
  const parts: string[] = [];
  if (author) parts.push(`id=${author.id}`);
  if (comment !== undefined) parts.push(`comment={${escapeNote(comment)}}`);
  return parts.length ? `[${parts.join(",")}]` : "";
}

/** The opening of a mark, up to and including its first `{`. */
function opening(kind: ReviewKind, author: ReviewAuthor | null): string {
  return `\\${kind}${option(author)}{`;
}

/** Wrap words in a comment. With no words, a comment on its own. */
export function commentEdit(
  text: string,
  from: number,
  to: number,
  note: string,
  author: ReviewAuthor | null,
): ReviewEdit {
  if (from === to) {
    return {
      from,
      to,
      insert: `\\comment${option(author)}{${escapeNote(note)}}`,
    };
  }
  // A selection that takes in the line break after it (a triple click) would
  // put the closing brace at the start of the next line.
  const words = text.slice(from, to);
  const end = from + words.trimEnd().length;
  const start = from + (words.length - words.trimStart().length);
  if (end <= start) return commentEdit(text, from, from, note, author);
  return {
    from: start,
    to: end,
    insert: `\\highlight${option(author, note)}{${text.slice(start, end)}}`,
  };
}

/** A reply, written after the last of a thread. */
export function replyEdit(
  thread: ReviewThread,
  note: string,
  author: ReviewAuthor | null,
): ReviewEdit {
  const last = thread.replies[thread.replies.length - 1] ?? thread.root;
  return {
    from: last.to,
    to: last.to,
    insert: `\\comment${option(author)}{${escapeNote(note)}}`,
  };
}

/** Accept a suggestion: keep what it proposes. */
export function acceptEdit(text: string, item: ReviewItem): ReviewEdit {
  switch (item.kind) {
    case "added":
    case "replaced":
    case "highlight":
      return {
        from: item.from,
        to: item.to,
        insert: text.slice(item.argFrom, item.argTo),
      };
    case "deleted":
    case "comment":
      return { from: item.from, to: item.to, insert: "" };
  }
}

/** Reject a suggestion: keep what was there. */
export function rejectEdit(text: string, item: ReviewItem): ReviewEdit {
  switch (item.kind) {
    case "added":
    case "comment":
      return { from: item.from, to: item.to, insert: "" };
    case "deleted":
    case "highlight":
      return {
        from: item.from,
        to: item.to,
        insert: text.slice(item.argFrom, item.argTo),
      };
    case "replaced":
      return {
        from: item.from,
        to: item.to,
        insert: text.slice(item.oldFrom!, item.oldTo!),
      };
  }
}

/** Resolve a comment thread: the words stay, the comment and its replies go. */
export function resolveEdits(text: string, thread: ReviewThread): ReviewEdit[] {
  return [thread.root, ...thread.replies].map((item) =>
    item.kind === "highlight"
      ? {
          from: item.from,
          to: item.to,
          insert: text.slice(item.argFrom, item.argTo),
        }
      : { from: item.from, to: item.to, insert: "" },
  );
}

/**
 * Accept or reject several suggestions at once. Nested ones are left for a
 * second pass: an edit inside an edit would be undone by the outer one.
 */
export function allEdits(
  text: string,
  items: ReviewItem[],
  accept: boolean,
): ReviewEdit[] {
  const edits: ReviewEdit[] = [];
  let reached = -1;
  for (const item of items) {
    if (!isSuggestion(item) || item.from < reached) continue;
    edits.push(accept ? acceptEdit(text, item) : rejectEdit(text, item));
    reached = item.to;
  }
  return edits;
}

/** Initials of a name, for `id=`: letters only, so it is a valid key. */
export function authorId(name: string): string {
  const words = name
    .split(/[\s,._-]+/u)
    .map((word) => Array.from(word).find((c) => /[A-Za-z]/.test(c)))
    .filter((c): c is string => c !== undefined);
  if (words.length === 0) return "R";
  const first = words[0]!;
  const last = words.length > 1 ? words[words.length - 1]! : "";
  return (first + last).toUpperCase();
}

/** Where the preamble ends: before `\begin{document}`. */
function preambleEnd(text: string): number | null {
  const at = text.indexOf("\\begin{document}");
  return at < 0 ? null : at;
}

/**
 * Make the document know the author: `\definechangesauthor` in the preamble,
 * after `\usepackage{changes}`. `null` if it already does, or if this text has
 * no preamble.
 */
export function requireAuthor(
  text: string,
  author: ReviewAuthor,
): ReviewEdit | null {
  if (authorsIn(text).has(author.id)) return null;
  const end = preambleEnd(text);
  if (end === null) return null;
  const name = author.name.replace(/[{}\\%#&$_^~]/g, "");
  const line = `\\definechangesauthor[name={${name}}]{${author.id}}\n`;
  const usepackage =
    /\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^}]*\bchanges\b[^}]*\}[^\n]*\n?/.exec(
      text.slice(0, end),
    );
  const at = usepackage ? usepackage.index + usepackage[0].length : end;
  return { from: at, to: at, insert: line };
}

// ---------------------------------------------------------------------------
// Suggesting

/** What the editor needs to know about reviewing. */
export interface ReviewConfig {
  suggesting: boolean;
  author: ReviewAuthor | null;
}

/** The current reviewer and whether typing is suggested. */
export const reviewConfig = Facet.define<ReviewConfig, ReviewConfig>({
  combine: (values) =>
    values[values.length - 1] ?? { suggesting: false, author: null },
});

/** Whether a position is strictly inside a mark's syntax (not its words). */
function inSyntax(item: ReviewItem, pos: number): boolean {
  if (pos > item.from && pos < item.argFrom) return true;
  if (item.oldFrom !== null && item.oldTo !== null) {
    if (pos > item.argTo && pos < item.oldFrom) return true;
    return pos > item.oldTo && pos < item.to;
  }
  return pos > item.argTo && pos < item.to;
}

/** The stretches of a mark that are markup rather than words. */
function syntaxOf(item: ReviewItem): [number, number][] {
  if (item.oldFrom !== null && item.oldTo !== null) {
    return [
      [item.from, item.argFrom],
      [item.argTo, item.oldFrom],
      [item.oldTo, item.to],
    ];
  }
  return [
    [item.from, item.argFrom],
    [item.argTo, item.to],
  ];
}

/**
 * Whether an edit cuts a mark: touches some of its markup without taking the
 * whole mark. An insertion cuts it only strictly inside the markup.
 */
function cuts(item: ReviewItem, from: number, to: number): boolean {
  if (from === to) return inSyntax(item, from);
  if (from <= item.from && to >= item.to) return false;
  return syntaxOf(item).some(([a, b]) => from < b && to > a);
}

/** Whether a range lies inside a mark's first argument. */
function inArg(item: ReviewItem, from: number, to: number): boolean {
  return from >= item.argFrom && to <= item.argTo;
}

/** Whether a range lies inside the old text of a `\replaced`. */
function inOld(item: ReviewItem, from: number, to: number): boolean {
  return item.oldFrom !== null && from >= item.oldFrom && to <= item.oldTo!;
}

/** Arguments whose text is a suggestion's or a comment's, which can be edited freely. */
function editable(item: ReviewItem): boolean {
  return (
    item.kind === "added" || item.kind === "replaced" || item.kind === "comment"
  );
}

/** The result of turning one edit into a suggestion. */
interface Suggested {
  changes: ReviewEdit[];
  /** Where the caret goes, in the coordinates *before* the change. */
  caret: number | null;
  /** How far the caret moves past `caret` once `changes` are applied. */
  shift: number;
}

/**
 * Turn one plain edit into the edit that suggests it.
 *
 * `backward` is whether a deletion was made by Backspace, which decides where
 * the caret ends up — before the struck text, so the next Backspace reaches
 * the character in front of it.
 */
export function suggest(
  text: string,
  items: ReviewItem[],
  from: number,
  to: number,
  insert: string,
  author: ReviewAuthor | null,
  backward: boolean,
): Suggested {
  const id = author?.id ?? null;
  const own = (item: ReviewItem) => item.author === id;
  const plain: Suggested = {
    changes: [{ from, to, insert }],
    caret: null,
    shift: 0,
  };

  // Inside struck text (deleted, or the old half of a replacement): there is
  // nothing there to change.
  const struck = items.find(
    (item) =>
      (item.kind === "deleted" && inArg(item, from, to)) ||
      (item.kind === "replaced" && inOld(item, from, to)),
  );

  // Inside a suggestion's own words or a comment's text: an edit to the
  // suggestion, not a new one.
  const within = struck
    ? undefined
    : [...items]
        .reverse()
        .find((item) => editable(item) && inArg(item, from, to));
  if (within) {
    // Emptied entirely: an insertion of nothing is no insertion, and a
    // replacement with nothing is a deletion.
    if (!insert && from === within.argFrom && to === within.argTo) {
      if (within.kind === "added") {
        return {
          changes: [{ from: within.from, to: within.to, insert: "" }],
          caret: within.from,
          shift: 0,
        };
      }
      if (within.kind === "replaced") {
        const old = text.slice(within.oldFrom!, within.oldTo!);
        const struckOld = `${opening("deleted", within.author ? { id: within.author, name: "" } : null)}${old}}`;
        return {
          changes: [{ from: within.from, to: within.to, insert: struckOld }],
          caret: within.from,
          shift: 0,
        };
      }
    }
    return plain;
  }

  // Deleting struck text: the caret steps over it instead, so holding
  // Backspace walks through it.
  if (struck && from !== to) {
    return { changes: [], caret: backward ? from : to, shift: 0 };
  }

  // Inside the markup itself (`\added[id=MB]{`): never split it.
  const splits = items.find((item) => cuts(item, from, to));

  if (from === to) {
    if (!insert) return plain;
    // Next to one's own insertion: grow it.
    const touching = items.find(
      (item) =>
        own(item) &&
        (item.kind === "added" || item.kind === "replaced") &&
        (from === item.to || from === item.argTo),
    );
    if (touching) {
      return {
        changes: [{ from: touching.argTo, to: touching.argTo, insert }],
        caret: touching.argTo,
        shift: insert.length,
      };
    }
    const startOf = items.find(
      (item) => own(item) && item.kind === "added" && from === item.from,
    );
    if (startOf) {
      return {
        changes: [{ from: startOf.argFrom, to: startOf.argFrom, insert }],
        caret: startOf.argFrom,
        shift: insert.length,
      };
    }
    // Inside the opening markup: before the mark, where the caret seemed to
    // be (a wrapped line's Home lands there). Inside the closing: after it.
    const at = struck
      ? struck.to
      : splits
        ? from < splits.argFrom
          ? splits.from
          : splits.to
        : from;
    const open = opening("added", author);
    return {
      changes: [{ from: at, to: at, insert: `${open}${insert}}` }],
      caret: at,
      shift: open.length + insert.length,
    };
  }

  // A deletion or a replacement.
  if (splits) {
    // Part of the markup and not the whole mark: refuse, and move the caret
    // to the edge of the mark, which is what the author was walking towards.
    // Backspace at the end of one's own insertion takes its last letter.
    if (
      backward &&
      own(splits) &&
      splits.kind === "added" &&
      to === splits.to &&
      splits.argTo > splits.argFrom
    ) {
      if (splits.argTo - splits.argFrom === 1) {
        return {
          changes: [{ from: splits.from, to: splits.to, insert: "" }],
          caret: splits.from,
          shift: 0,
        };
      }
      return {
        changes: [{ from: splits.argTo - 1, to: splits.argTo, insert: "" }],
        caret: splits.argTo - 1,
        shift: 0,
      };
    }
    return { changes: [], caret: backward ? splits.from : splits.to, shift: 0 };
  }

  const inside = items.filter((item) => item.from >= from && item.to <= to);
  if (inside.length === 0) {
    const removed = text.slice(from, to);
    if (insert) {
      const open = opening("replaced", author);
      return {
        changes: [{ from, to, insert: `${open}${insert}}{${removed}}` }],
        caret: from,
        shift: open.length + insert.length,
      };
    }
    // Next to one's own deletion: grow it.
    const before = items.find(
      (item) => own(item) && item.kind === "deleted" && item.from === to,
    );
    if (before) {
      const head = text.slice(before.from, before.argFrom);
      return {
        changes: [{ from, to: before.argFrom, insert: head + removed }],
        caret: from,
        shift: 0,
      };
    }
    const after = items.find(
      (item) => own(item) && item.kind === "deleted" && item.to === from,
    );
    if (after) {
      return {
        changes: [{ from: after.argTo, to, insert: `${removed}}` }],
        caret: after.argTo,
        shift: removed.length + 1,
      };
    }
    const wrapped = `${opening("deleted", author)}${removed}}`;
    return {
      changes: [{ from, to, insert: wrapped }],
      caret: from,
      shift: backward ? 0 : wrapped.length,
    };
  }

  // A selection that holds whole marks: strike the plain text between them,
  // drop insertions (deleting a suggestion rejects it), keep everything else.
  const changes: ReviewEdit[] = [];
  let cursor = from;
  const strike = (a: number, b: number) => {
    if (b > a)
      changes.push({
        from: a,
        to: b,
        insert: `${opening("deleted", author)}${text.slice(a, b)}}`,
      });
  };
  let reached = from;
  for (const item of inside) {
    if (item.from < reached) continue;
    strike(cursor, item.from);
    if (item.kind === "added")
      changes.push({ from: item.from, to: item.to, insert: "" });
    cursor = item.to;
    reached = item.to;
  }
  strike(cursor, to);
  if (insert) {
    const open = opening("added", author);
    changes.unshift({ from, to: from, insert: `${open}${insert}}` });
    return { changes, caret: from, shift: open.length + insert.length };
  }
  return { changes, caret: from, shift: 0 };
}

/** Transactions that are the author typing or deleting. */
function isTyping(tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  if (tr.isUserEvent("input.format")) return false;
  return tr.isUserEvent("input") || tr.isUserEvent("delete");
}

/** Rewrites typing into suggestions while suggesting is on. */
const suggestFilter = EditorState.transactionFilter.of((tr) => {
  const config = tr.startState.facet(reviewConfig);
  if (!config.suggesting || !isTyping(tr)) return tr;

  const text = tr.startState.doc.toString();
  const items = reviewItems(text);
  const backward = tr.isUserEvent("delete.backward");
  const changes: ReviewEdit[] = [];
  let caret: number | null = null;
  let shift = 0;
  let count = 0;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    count++;
    const result = suggest(
      text,
      items,
      fromA,
      toA,
      inserted.toString(),
      config.author,
      backward,
    );
    changes.push(...result.changes);
    caret = result.caret;
    shift = result.shift;
  });

  const spec: ChangeSpec[] = changes.map((change) => ({ ...change }));
  const set = tr.startState.changes(spec);
  let selection: EditorSelection | undefined;
  if (count === 1 && caret !== null) {
    selection = EditorSelection.single(set.mapPos(caret, -1) + shift);
  } else {
    selection = tr.startState.selection.map(set, 1);
  }
  return {
    changes: set,
    selection,
    userEvent: tr.annotation(Transaction.userEvent) ?? "input",
    scrollIntoView: true,
  };
});

// ---------------------------------------------------------------------------
// Drawing

/** A comment in the rich view: a small mark with the author's initials. */
class NoteWidget extends WidgetType {
  constructor(
    readonly author: string,
    readonly note: string,
    readonly colour: string,
  ) {
    super();
  }
  override eq(other: NoteWidget): boolean {
    return (
      other.author === this.author &&
      other.note === this.note &&
      other.colour === this.colour
    );
  }
  toDOM(): HTMLElement {
    const mark = document.createElement("span");
    mark.className = "cm-yaz-review-note";
    mark.textContent = this.author || "✎";
    mark.title = this.note;
    mark.style.setProperty("--yaz-review-colour", `var(${this.colour})`);
    return mark;
  }
}

interface Drawn {
  items: ReviewItem[];
  decorations: DecorationSet;
  atomic: DecorationSet;
}

function draw(state: EditorState): Drawn {
  const text = state.doc.toString();
  const items = reviewItems(text);
  const rich = state.field(richTextEnabled, false) ?? false;
  const palette = authorColours(items);
  const ranges: ReturnType<Decoration["range"]>[] = [];
  const hide: ReturnType<Decoration["range"]>[] = [];
  const hidden = Decoration.replace({});
  const syntax = Decoration.mark({ class: "cm-yaz-review-markup" });

  const markup = (from: number, to: number) => {
    if (to <= from) return;
    if (rich) hide.push(hidden.range(from, to));
    else ranges.push(syntax.range(from, to));
  };
  const words = (cls: string, from: number, to: number, colour: string) => {
    if (to <= from) return;
    ranges.push(
      Decoration.mark({
        class: cls,
        attributes: { style: `--yaz-review-colour: var(${colour})` },
      }).range(from, to),
    );
  };

  for (const item of items) {
    const colour = palette.get(item.author ?? "") ?? "--yaz-presence-1";
    if (item.kind === "comment") {
      if (rich) {
        hide.push(
          Decoration.replace({
            widget: new NoteWidget(item.author ?? "", item.note ?? "", colour),
          }).range(item.from, item.to),
        );
      } else {
        markup(item.from, item.argFrom);
        words("cm-yaz-review-comment", item.argFrom, item.argTo, colour);
        markup(item.argTo, item.to);
      }
      continue;
    }
    markup(item.from, item.argFrom);
    const cls =
      item.kind === "deleted"
        ? "cm-yaz-review-deleted"
        : item.kind === "highlight"
          ? "cm-yaz-review-highlight"
          : "cm-yaz-review-added";
    words(cls, item.argFrom, item.argTo, colour);
    if (item.oldFrom !== null && item.oldTo !== null) {
      markup(item.argTo, item.oldFrom);
      words("cm-yaz-review-deleted", item.oldFrom, item.oldTo, colour);
      markup(item.oldTo, item.to);
    } else {
      markup(item.argTo, item.to);
    }
  }

  // Nested marks would hand CodeMirror overlapping replacements; the outer one
  // is kept, and the inner one shows as its words.
  const kept: typeof hide = [];
  let reached = -1;
  for (const range of hide.sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (range.from < reached) continue;
    kept.push(range);
    reached = range.to;
  }
  return {
    items,
    decorations: Decoration.set([...ranges, ...kept], true),
    atomic: Decoration.set(kept, true),
  };
}

const drawn = StateField.define<Drawn>({
  create: draw,
  update(value, tr) {
    const richBefore = tr.startState.field(richTextEnabled, false);
    const richAfter = tr.state.field(richTextEnabled, false);
    if (!tr.docChanged && richBefore === richAfter) return value;
    return draw(tr.state);
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).atomic),
  ],
});

/** The mark the caret is in, if any: the innermost. */
export function itemAt(items: ReviewItem[], pos: number): ReviewItem | null {
  let found: ReviewItem | null = null;
  for (const item of items) {
    if (item.from <= pos && pos <= item.to) found = item;
  }
  return found;
}

/** Ask the shell to reply to a thread; set by the editor's owner. */
export const reviewReply = Facet.define<
  (thread: ReviewThread) => void,
  ((thread: ReviewThread) => void) | null
>({ combine: (values) => values[values.length - 1] ?? null });

function button(label: string, run: () => void, cls = ""): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  if (cls) element.className = cls;
  // Before the editor sees the press, so the caret stays where it is.
  element.addEventListener("mousedown", (event) => event.preventDefault());
  element.addEventListener("click", run);
  return element;
}

/** Apply review edits as one undoable step. */
export function applyReview(view: EditorView, edits: ReviewEdit[]): void {
  if (edits.length === 0) return;
  view.dispatch({
    changes: edits,
    // Marked as formatting so a suggesting filter leaves it alone: accepting
    // is not typing.
    userEvent: "input.format.review",
  });
}

/** The card for a mark: who, what, the thread, and its buttons. Shown at the caret and in the margin. */
export function card(view: EditorView, item: ReviewItem): HTMLElement {
  const state = view.state;
  const text = state.doc.toString();
  const names = authorsIn(text);
  const dom = document.createElement("div");
  dom.className = "cm-yaz-review-card";

  const head = document.createElement("div");
  head.className = "cm-yaz-review-head";
  const who = item.author
    ? (names.get(item.author) ?? item.author)
    : t("review-anonymous");
  head.textContent = `${who} · ${t(`review-kind-${item.kind}`)}`;
  dom.append(head);

  const items = state.field(drawn).items;
  const thread = threads(text, items).find(
    (candidate) => candidate.root === item || candidate.replies.includes(item),
  );
  if (thread) {
    for (const entry of [thread.root, ...thread.replies]) {
      const line = document.createElement("div");
      line.className = "cm-yaz-review-line";
      const by = entry.author ? (names.get(entry.author) ?? entry.author) : "";
      line.textContent = by ? `${by}: ${entry.note ?? ""}` : (entry.note ?? "");
      dom.append(line);
    }
  } else if (item.note) {
    const line = document.createElement("div");
    line.className = "cm-yaz-review-line";
    line.textContent = item.note;
    dom.append(line);
  }

  const actions = document.createElement("div");
  actions.className = "cm-yaz-review-actions";
  if (isSuggestion(item)) {
    actions.append(
      button(
        t("review-accept"),
        () => applyReview(view, [acceptEdit(text, item)]),
        "accept",
      ),
      button(
        t("review-reject"),
        () => applyReview(view, [rejectEdit(text, item)]),
        "reject",
      ),
    );
  }
  if (thread) {
    const reply = state.facet(reviewReply);
    if (reply) actions.append(button(t("review-reply"), () => reply(thread)));
    actions.append(
      button(
        t("review-resolve"),
        () => applyReview(view, resolveEdits(text, thread)),
        "accept",
      ),
    );
  }
  dom.append(actions);
  return dom;
}

/** Which mark each card is about, by where it starts. */
const shown = new WeakMap<Tooltip, number>();

const tooltip = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    const range = tr.state.selection.main;
    if (!range.empty) return null;
    const item = itemAt(tr.state.field(drawn).items, range.head);
    if (!item) return null;
    // The same card while it is about the same mark: a new one on every
    // transaction would swap the button out from under a click.
    if (value && !tr.docChanged && shown.get(value) === item.from) return value;
    const tip: Tooltip = {
      pos: item.from,
      above: true,
      strictSide: false,
      arrow: false,
      create: (view) => ({ dom: card(view, item) }),
    };
    shown.set(tip, item.from);
    return tip;
  },
  provide: (field) => showTooltip.from(field),
});

const theme = EditorView.baseTheme({
  ".cm-yaz-review-added": {
    color: "var(--yaz-review-colour)",
    textDecoration: "underline",
    textDecorationColor: "var(--yaz-review-colour)",
  },
  ".cm-yaz-review-deleted": {
    color: "var(--yaz-review-colour)",
    textDecoration: "line-through",
    opacity: "0.75",
  },
  ".cm-yaz-review-highlight": {
    backgroundColor:
      "color-mix(in srgb, var(--yaz-review-colour) 18%, transparent)",
    borderBlockEnd: "2px solid var(--yaz-review-colour)",
  },
  ".cm-yaz-review-comment": {
    color: "var(--yaz-review-colour)",
    fontStyle: "italic",
  },
  ".cm-yaz-review-markup": { opacity: "0.45" },
  ".cm-yaz-review-note": {
    display: "inline-block",
    paddingInline: "0.3em",
    marginInline: "0.15em",
    borderRadius: "0.6em",
    fontSize: "0.75em",
    color: "var(--yaz-text-on-accent)",
    backgroundColor: "var(--yaz-review-colour)",
    cursor: "default",
    verticalAlign: "super",
  },
  ".cm-tooltip.cm-yaz-review-card, .cm-yaz-review-card": {
    padding: "0.4em 0.6em",
    maxInlineSize: "28em",
    fontSize: "0.85em",
  },
  ".cm-yaz-review-head": { fontWeight: "600", marginBlockEnd: "0.25em" },
  ".cm-yaz-review-line": { whiteSpace: "pre-wrap", marginBlockEnd: "0.2em" },
  ".cm-yaz-review-actions": {
    display: "flex",
    gap: "0.4em",
    marginBlockStart: "0.35em",
  },
  ".cm-yaz-review-actions button": {
    font: "inherit",
    paddingInline: "0.6em",
    cursor: "pointer",
  },
});

/** Reviewing in the editor: marks drawn, a card at the caret, and suggesting. */
export function review(config: ReviewConfig): Extension {
  return [reviewConfig.of(config), drawn, tooltip, suggestFilter, theme];
}

/** The marks the editor currently holds. */
export function reviewItemsOf(state: EditorState): ReviewItem[] {
  return state.field(drawn, false)?.items ?? reviewItems(state.doc.toString());
}
