/**
 * Notes for the agent and the agent's suggestions, in the text (ADR-0042).
 *
 * A note is kept beside the paper and anchored by the text it is about: the
 * exact quote and a little context either side, found again by that text.
 * The agent answers with ordinary review suggestions (ADR-0040) under its own
 * reviewer id; accepting one keeps the new words as `\ai` text, to be proofed.
 */
import type { ReviewAuthor, ReviewEdit, ReviewItem } from "../editor/review";

/** The reviewer the agent suggests as. */
export const AGENT: ReviewAuthor = { id: "AGENT", name: "AI agent" };

/** Whether a review mark is the agent's. */
export function isAgent(item: Pick<ReviewItem, "author">): boolean {
  return item.author === AGENT.id;
}

/** How much context is kept either side of a quote. */
const CONTEXT = 32;

/** What anchors a note: the quote and its surroundings. */
export interface Anchor {
  quote: string;
  prefix: string;
  suffix: string;
}

/** The anchor for a stretch of text. */
export function anchorOf(text: string, from: number, to: number): Anchor {
  return {
    quote: text.slice(from, to),
    prefix: text.slice(Math.max(0, from - CONTEXT), from),
    suffix: text.slice(to, to + CONTEXT),
  };
}

/** How many characters two strings share at their ends (`back`) or starts. */
function shared(a: string, b: string, back: boolean): number {
  let n = 0;
  const max = Math.min(a.length, b.length);
  while (n < max) {
    const x = back ? a[a.length - 1 - n] : a[n];
    const y = back ? b[b.length - 1 - n] : b[n];
    if (x !== y) break;
    n += 1;
  }
  return n;
}

/** The one-based line an offset is on. */
export function lineAt(text: string, offset: number, base = 0): number {
  let line = 1;
  for (let i = base; i < offset; i += 1)
    if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

/**
 * Where an anchor's text is now, or null if it is gone.
 *
 * Every occurrence of the quote counts; the one whose surroundings match best
 * wins, and among equals the one nearest the remembered line.
 */
export function findAnchor(
  text: string,
  anchor: Anchor,
  line: number | null = null,
  base = 0,
  end = text.length,
): { from: number; to: number } | null {
  if (!anchor.quote) return null;
  let best: { at: number; score: number } | null = null;
  let at = text.indexOf(anchor.quote, base);
  while (at !== -1 && at + anchor.quote.length <= end) {
    const before = text.slice(Math.max(base, at - CONTEXT), at);
    const after = text.slice(
      at + anchor.quote.length,
      at + anchor.quote.length + CONTEXT,
    );
    let score =
      shared(before, anchor.prefix, true) + shared(after, anchor.suffix, false);
    if (line !== null) score -= Math.abs(lineAt(text, at, base) - line) / 1000;
    if (!best || score > best.score) best = { at, score };
    at = text.indexOf(anchor.quote, at + 1);
  }
  return best ? { from: best.at, to: best.at + anchor.quote.length } : null;
}

function balanced(source: string): boolean {
  let depth = 0;
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (c === "\\") {
      i += 1;
      continue;
    }
    if (c === "{") depth += 1;
    else if (c === "}" && --depth < 0) return false;
  }
  return depth === 0;
}

const MARKUP = /\\(?:ai|proofed|added|deleted|replaced|highlight|comment)\b/;

/** Why a suggestion cannot be written, as a sentence for the agent. */
export class Refused extends Error {}

/**
 * The edit that writes an agent's suggestion: `find` must occur in the text
 * (once, or nearest `near` when it is given) and becomes `replace`, as a
 * tracked suggestion. A pure addition before or after the found words is an
 * `\added`, an empty replacement a `\deleted`.
 */
export function suggestionEdit(
  text: string,
  find: string,
  replace: string,
  near: number | null = null,
  base = 0,
  end = text.length,
): ReviewEdit {
  if (!find) throw new Refused("`find` must name existing text.");
  if (MARKUP.test(replace) || MARKUP.test(find))
    throw new Refused(
      "No review or AI marks in `find` or `replace`: yaz writes those.",
    );
  if (!balanced(replace)) throw new Refused("`replace` has unbalanced braces.");
  if (find === replace) throw new Refused("`replace` is the same as `find`.");

  const found: number[] = [];
  let at = text.indexOf(find, base);
  while (at !== -1 && at + find.length <= end) {
    found.push(at);
    at = text.indexOf(find, at + 1);
  }
  if (found.length === 0)
    throw new Refused(
      "`find` does not occur in the file. Copy it exactly from the source.",
    );
  let start: number;
  if (found.length === 1) start = found[0]!;
  else if (near !== null)
    start = found.reduce((a, b) =>
      Math.abs(b - near) < Math.abs(a - near) ? b : a,
    );
  else
    throw new Refused(
      `\`find\` occurs ${found.length} times. Include more words so it occurs once.`,
    );

  const id = `[id=${AGENT.id}]`;
  const stop = start + find.length;
  if (replace === "")
    return { from: start, to: stop, insert: `\\deleted${id}{${find}}` };
  if (replace.startsWith(find))
    return {
      from: stop,
      to: stop,
      insert: `\\added${id}{${replace.slice(find.length)}}`,
    };
  if (replace.endsWith(find))
    return {
      from: start,
      to: start,
      insert: `\\added${id}{${replace.slice(0, -find.length)}}`,
    };
  return {
    from: start,
    to: stop,
    insert: `\\replaced${id}{${replace}}{${find}}`,
  };
}

/**
 * Accept an agent's suggestion. New words stay AI text, `\ai[]{…}`, to be
 * proofed in AI writing: agreeing with a change is not checking it.
 */
export function agentAcceptEdit(text: string, item: ReviewItem): ReviewEdit {
  if (item.kind === "added" || item.kind === "replaced") {
    const words = text.slice(item.argFrom, item.argTo);
    return {
      from: item.from,
      to: item.to,
      insert: words.trim() ? `\\ai[]{${words}}` : words,
    };
  }
  return { from: item.from, to: item.to, insert: "" };
}

/**
 * Accept or reject all of the agent's suggestions at once. Nested ones wait
 * for a second pass, as in the colleagues' review.
 */
export function agentAllEdits(
  text: string,
  items: ReviewItem[],
  accept: boolean,
): ReviewEdit[] {
  const edits: ReviewEdit[] = [];
  let reached = -1;
  for (const item of items) {
    if (!isAgent(item) || item.kind === "comment" || item.kind === "highlight")
      continue;
    if (item.from < reached) continue;
    if (accept) edits.push(agentAcceptEdit(text, item));
    else if (item.kind === "added")
      edits.push({ from: item.from, to: item.to, insert: "" });
    else if (item.kind === "deleted")
      edits.push({
        from: item.from,
        to: item.to,
        insert: text.slice(item.argFrom, item.argTo),
      });
    else
      edits.push({
        from: item.from,
        to: item.to,
        insert: text.slice(item.oldFrom!, item.oldTo!),
      });
    reached = item.to;
  }
  return edits;
}

/** An `\ai` or `\proofed` sentence in the text. */
export interface AiMark {
  kind: "ai" | "proofed";
  from: number;
  to: number;
  body: string;
}

/** Every `\ai[…]{…}` and `\proofed[…]{…}` in a text, in order. */
export function aiMarks(text: string): AiMark[] {
  const marks: AiMark[] = [];
  const pattern = /\\(ai|proofed)\s*\[[^\]]*\]\s*\{/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let i = open; i < text.length; i += 1) {
      const c = text[i];
      if (c === "\\") {
        i += 1;
        continue;
      }
      if (c === "{") depth += 1;
      else if (c === "}" && --depth === 0) {
        close = i;
        break;
      }
    }
    if (close === -1) continue;
    marks.push({
      kind: match[1] as "ai" | "proofed",
      from: match.index,
      to: close + 1,
      body: text.slice(open + 1, close),
    });
  }
  return marks;
}
