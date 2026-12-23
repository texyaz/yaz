/**
 * Words, between the PDF and the source.
 *
 * SyncTeX knows lines, not words: it says which line of the source a point in
 * the PDF came from, and where on the page a line was set. Getting from there
 * to the word is done here, with the text both sides already hold — the PDF's
 * text runs from pdf.js, and the buffer. A word that cannot be found again
 * leaves the answer at the line, which is what SyncTeX alone gave.
 */

/** A run of text on a page, in PDF points from the top left. */
export interface TextRun {
  text: string;
  x: number;
  /** Top of the run. */
  y: number;
  width: number;
  height: number;
}

/** pdf.js's own shape for a text item, as far as this needs it. */
export interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/** A word in the PDF, with the words either side of it to tell repeats apart. */
export interface PdfWord {
  word: string;
  before: string[];
  after: string[];
}

/** A place on a page, in PDF points from the top left. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const LETTER = /[\p{L}\p{N}]/u;

/**
 * Turn pdf.js items into runs measured from the top of the page.
 *
 * pdf.js puts a run's origin on its baseline, measured from the bottom.
 */
export function runsOf(
  items: readonly PdfTextItem[],
  pageHeight: number,
): TextRun[] {
  const runs: TextRun[] = [];
  for (const item of items) {
    if (!item.str || !item.transform) continue;
    const height = item.height || Math.abs(item.transform[3] ?? 0) || 10;
    const baseline = pageHeight - (item.transform[5] ?? 0);
    runs.push({
      text: item.str,
      x: item.transform[4] ?? 0,
      y: baseline - height,
      width: item.width,
      height: height * 1.25,
    });
  }
  return runs;
}

/** The words of a string, in order, with where each starts. */
function wordsIn(text: string): { word: string; at: number }[] {
  const out: { word: string; at: number }[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) {
    out.push({ word: match[0].replace(/[-'’]+$/u, ""), at: match.index ?? 0 });
  }
  return out;
}

/**
 * The word under a point, or null when the point is not on text.
 *
 * A character's place in a run is estimated from the run's width: pdf.js
 * reports a run, not its glyphs, and proportional spacing is close enough to
 * pick the right word, which is all that is asked.
 */
export function wordAt(
  runs: readonly TextRun[],
  x: number,
  y: number,
): PdfWord | null {
  const index = runs.findIndex(
    (run) =>
      x >= run.x - 1 &&
      x <= run.x + run.width + 1 &&
      y >= run.y - 1 &&
      y <= run.y + run.height + 1,
  );
  if (index === -1) return null;
  const run = runs[index]!;
  const words = wordsIn(run.text);
  if (words.length === 0) return null;

  const share = run.width > 0 ? (x - run.x) / run.width : 0;
  const character = Math.max(
    0,
    Math.min(run.text.length - 1, Math.floor(share * run.text.length)),
  );
  let chosen = 0;
  for (let i = 0; i < words.length; i += 1) {
    if (words[i]!.at <= character) chosen = i;
  }
  // A click on the space after a word belongs to the word before it, which
  // the loop above already chose; a click before the first word, to the first.

  // Context from neighbouring runs too, since a run is often a single word.
  const previous = runs
    .slice(Math.max(0, index - 3), index)
    .flatMap((r) => wordsIn(r.text));
  const next = runs.slice(index + 1, index + 4).flatMap((r) => wordsIn(r.text));
  const all = [...previous, ...words, ...next].map((w) => w.word);
  const at = previous.length + chosen;
  return {
    word: all[at]!,
    before: all.slice(Math.max(0, at - 3), at),
    after: all.slice(at + 1, at + 4),
  };
}

/** Where a line starts in a text, by one-based number; the end if there are fewer. */
function lineStart(text: string, line: number): number {
  let start = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf("\n", start);
    if (next === -1) return text.length;
    start = next + 1;
  }
  return start;
}

function escape(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Find a PDF word in the source near the line SyncTeX named.
 *
 * Every whole-word occurrence within a few lines either side is scored by how
 * many of its neighbours match the PDF's, then by how near the line it is. A
 * word hyphenated across lines in the PDF is matched by its first part.
 *
 * `base` is where the file starts in `text`, for a buffer holding several.
 */
export function findInSource(
  text: string,
  line: number,
  found: PdfWord,
  base = 0,
  end = text.length,
): { from: number; to: number } | null {
  // Near the line first; SyncTeX is only line-accurate at a paragraph's
  // edges, so further out if nothing is near, within the file.
  for (const radius of [3, 30, Number.POSITIVE_INFINITY]) {
    const at = findWithin(text, line, found, base, end, radius);
    if (at) return at;
  }
  return null;
}

function findWithin(
  text: string,
  line: number,
  found: PdfWord,
  base: number,
  end: number,
  radius: number,
): { from: number; to: number } | null {
  const word = found.word;
  if (!word || !LETTER.test(word)) return null;
  const window = text.slice(base, end);
  const from = Number.isFinite(radius)
    ? lineStart(window, Math.max(1, line - radius))
    : 0;
  const to = Number.isFinite(radius)
    ? lineStart(window, line + radius + 1)
    : window.length;
  const target = lineStart(window, line);
  const region = window.slice(from, to);

  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}`, "gu");
  let best: { at: number; score: number } | null = null;
  for (const match of region.matchAll(pattern)) {
    const at = from + (match.index ?? 0);
    const before = window.slice(Math.max(0, at - 200), at);
    const after = window.slice(at + word.length, at + word.length + 200);
    const beforeWords = wordsIn(before).map((w) => w.word);
    const afterWords = wordsIn(after).map((w) => w.word);
    let score = 0;
    for (const w of found.before)
      if (beforeWords.slice(-8).includes(w)) score += 2;
    for (const w of found.after)
      if (afterWords.slice(0, 8).includes(w)) score += 2;
    const lineOf = window.slice(0, at).split("\n").length;
    score -= Math.abs(lineOf - line) * 0.5;
    if (at >= target && at < lineStart(window, line + 1)) score += 1;
    if (!best || score > best.score) best = { at, score };
  }
  if (!best) return null;
  // A whole word: the occurrence may be the start of a longer one when the
  // PDF hyphenated it, so extend to the end of the word in the source.
  let stop = best.at + word.length;
  while (stop < window.length && LETTER.test(window[stop]!)) stop += 1;
  return { from: base + best.at, to: base + stop };
}

/**
 * Where a word sits on a page, near the line SyncTeX gave for it.
 *
 * Looks in the runs whose middle lies within the line's band (a line above
 * and below allowed), takes the occurrence nearest the line's start, and
 * measures it the same proportional way `wordAt` reads one.
 */
export function findOnPage(
  runs: readonly TextRun[],
  word: string,
  line: Box,
): Box | null {
  const wanted = word.trim();
  if (!wanted) return null;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(wanted)}`, "u");
  const slack = Math.max(line.height, 12) * 1.5;
  let best: { box: Box; distance: number } | null = null;
  for (const run of runs) {
    const middle = run.y + run.height / 2;
    if (middle < line.y - slack || middle > line.y + line.height + slack)
      continue;
    const match = pattern.exec(run.text);
    if (!match) continue;
    const per = run.text.length > 0 ? run.width / run.text.length : 0;
    const box = {
      x: run.x + per * match.index,
      y: run.y,
      width: Math.max(per * wanted.length, 4),
      height: run.height,
    };
    const distance =
      Math.abs(middle - (line.y + line.height / 2)) * 4 +
      Math.abs(box.x - line.x) / 100;
    if (!best || distance < best.distance) best = { box, distance };
  }
  return best?.box ?? null;
}

/** The word a selection names: the first word in it, trimmed of markup. */
export function selectedWord(text: string): string | null {
  const plain = text.replace(/\\[a-zA-Z@]+\*?/g, " ").replace(/[{}[\]]/g, " ");
  return wordsIn(plain)[0]?.word ?? null;
}

/** The words of a stretch of text, as `wordAt` reads them. */
export function wordList(text: string): string[] {
  return wordsIn(text).map((w) => w.word);
}

/** A point on a page, in PDF points from the top left. */
export interface PagePoint {
  page: number;
  x: number;
  y: number;
}

/** A stretch of text selected in the PDF: where it starts and ends, and its words. */
export interface PdfPick {
  start: PagePoint;
  end: PagePoint;
  words: string[];
}

/**
 * The PDF words to look for at the start of a pick, best first, with context
 * from inside the pick. Several, because the first may be the second half of
 * a word hyphenated across a line, which the source does not have.
 */
export function pickEnds(pick: PdfPick): { firsts: PdfWord[] } | null {
  const words = pick.words;
  if (words.length === 0) return null;
  const firsts: PdfWord[] = [];
  for (let i = 0; i < Math.min(3, words.length); i += 1) {
    firsts.push({
      word: words[i]!,
      before: [],
      after: words.slice(i + 1, i + 4),
    });
  }
  return { firsts };
}

/**
 * Where a selection that starts at `from` in the source ends: its last word
 * that the source has, counted on from the start — the n-th occurrence of that
 * word after `from`, n being how often it occurs in the selection. Reading
 * forward from a known start is surer than asking SyncTeX for the end's line,
 * which inside a long paragraph is only approximate.
 */
export function endInSource(
  text: string,
  from: number,
  words: readonly string[],
): number | null {
  const limit = from + 60 * words.length + 400;
  for (let j = words.length - 1; j >= Math.max(1, words.length - 3); j -= 1) {
    const word = words[j]!;
    if (!LETTER.test(word)) continue;
    const times = words.slice(0, j + 1).filter((w) => w === word).length;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}`, "gu");
    pattern.lastIndex = from;
    let seen = 0;
    for (
      let match = pattern.exec(text);
      match && match.index < limit;
      match = pattern.exec(text)
    ) {
      seen += 1;
      if (seen === times) {
        let stop = match.index + word.length;
        while (stop < text.length && LETTER.test(text[stop]!)) stop += 1;
        return stop;
      }
    }
  }
  return null;
}

/**
 * The word at a character of one of a page's text items, with its
 * neighbours — exact, where `wordAt` estimates the character from a width.
 * `items` are the page's strings in the text layer's order, `index` the item
 * the pointer is in and `offset` the character in it.
 *
 * A word hyphenated at the end of a line is put back together, whichever half
 * was clicked, because the source has it whole.
 */
export function wordInItems(
  items: readonly string[],
  index: number,
  offset: number,
): PdfWord | null {
  const tokens = pageTokens(items);
  const at = tokens.findIndex(
    (token) =>
      (token.item === index && token.from <= offset && offset <= token.to) ||
      (token.endItem === index && token.endFrom <= offset && offset <= token.endTo),
  );
  if (at === -1) return null;
  const words = tokens.map((token) => token.word);
  return {
    word: words[at]!,
    before: words.slice(Math.max(0, at - 3), at),
    after: words.slice(at + 1, at + 4),
  };
}

/** A word of a page, where it starts and where it ends among the items. */
export interface PageToken {
  word: string;
  item: number;
  from: number;
  /** End of the part in `item`. */
  to: number;
  /** Where the word ends: another item when it was hyphenated across lines. */
  endItem: number;
  endFrom: number;
  endTo: number;
}

/** The words of a page's items in reading order, hyphenated words joined. */
export function pageTokens(items: readonly string[]): PageToken[] {
  const tokens: PageToken[] = [];
  let open: PageToken | null = null;
  for (const [item, text] of items.entries()) {
    const words = wordsIn(text);
    for (const [n, { word, at }] of words.entries()) {
      // A line number between the halves (lineno) is not part of the word.
      if (open && n === 0 && /^\p{N}+$/u.test(word)) continue;
      if (open && n === 0) {
        // The second half of "construc-" / "tion".
        open.word += word;
        open.endItem = item;
        open.endFrom = at;
        open.endTo = at + word.length;
        open = null;
        continue;
      }
      open = null;
      const token: PageToken = {
        word,
        item,
        from: at,
        to: at + word.length,
        endItem: item,
        endFrom: at,
        endTo: at + word.length,
      };
      tokens.push(token);
      const rest = text.slice(at + word.length);
      if (n === words.length - 1 && /^[-‐]\s*$/u.test(rest) && /\p{Ll}$/u.test(word))
        open = token;
    }
    // An item without words between the halves (a line end) keeps it open.
  }
  return tokens;
}

/**
 * The words of a stretch of LaTeX as they will read in the PDF, roughly:
 * comments, citations and references, which print as something else, are
 * left out, and commands are taken away but their arguments kept.
 */
export function sourceWords(text: string): string[] {
  const plain = text
    .replace(/(?<!\\)%.*$/gm, " ")
    .replace(
      /\\(?:[a-zA-Z]*cite[a-zA-Z]*|[a-zA-Z]*ref|label|url|href)\*?(?:\s*\[[^\]]*\])*\s*\{[^}]*\}/g,
      " ",
    )
    .replace(/\\[a-zA-Z@]+\*?/g, " ")
    .replace(/[{}[\]~]/g, " ");
  return wordsIn(plain).map((w) => w.word);
}

/** A stretch of a page's text: from a character of one item to one of another. */
export interface PageSpan {
  startItem: number;
  startOffset: number;
  endItem: number;
  endOffset: number;
}

/**
 * Where the words of a selection in the source stand on a page.
 *
 * The start is the occurrence of the selection's first words whose followers
 * match best, nearer `near` (SyncTeX's line) breaking ties — SyncTeX alone
 * puts it on the right line only at a paragraph's edges. The end is counted
 * on from there, the n-th occurrence of the last word, as `endInSource` does
 * the other way. `tops` gives each item's top, to measure nearness.
 */
export function spanOnPage(
  items: readonly string[],
  tops: readonly number[],
  words: readonly string[],
  near: Box,
): PageSpan | null {
  if (words.length === 0) return null;
  const tokens = pageTokens(items);
  const page = tokens.map((token) => token.word);
  let best: { at: number; skipped: number; score: number } | null = null;
  for (let k = 0; k < Math.min(3, words.length); k += 1) {
    const wanted = words[k]!;
    const following = words.slice(k + 1, k + 6);
    for (const [at, word] of page.entries()) {
      if (word !== wanted) continue;
      const ahead = page.slice(at + 1, at + 8);
      let score = -k * 3;
      for (const w of following) if (ahead.includes(w)) score += 2;
      const top = tops[tokens[at]!.item] ?? near.y;
      score -= Math.abs(top - near.y) / 40;
      if (!best || score > best.score) best = { at, skipped: k, score };
    }
    if (best && best.skipped === k && following.length > 0 && best.score > 0) break;
  }
  if (!best) return null;
  const start = tokens[best.at]!;
  const rest = words.slice(best.skipped);
  let end = start;
  const limit = best.at + rest.length * 2 + 20;
  search: for (let j = rest.length - 1; j >= Math.max(1, rest.length - 3); j -= 1) {
    const word = rest[j]!;
    const times = rest.slice(0, j + 1).filter((w) => w === word).length;
    let seen = 0;
    for (let i = best.at; i < Math.min(page.length, limit); i += 1) {
      if (page[i] !== word) continue;
      seen += 1;
      if (seen === times) {
        end = tokens[i]!;
        break search;
      }
    }
  }
  // A selection running on to the next page ends at the bottom of this one.
  if (end === start && rest.length > 3 && best.at + rest.length > page.length)
    end = tokens[tokens.length - 1]!;
  return {
    startItem: start.item,
    startOffset: start.from,
    endItem: end.endItem,
    endOffset: end.endTo,
  };
}
