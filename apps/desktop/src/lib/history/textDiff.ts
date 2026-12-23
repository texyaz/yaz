/**
 * What changed between two versions of a text, for showing in the text.
 *
 * Lines first, then words inside the lines that changed: a paragraph in LaTeX
 * is often one long line, and "this line was replaced" for a line in which one
 * word changed is the unhelpful answer a plain line diff gives.
 *
 * No library: the two things compared are two versions of one source file, a
 * few thousand lines at most, and a longest-common-subsequence table over
 * what is left after the unchanged head and tail is small enough to be simple.
 */

/** A stretch of the newer text, or a stretch that is only in the older one. */
export interface Part {
  kind: "same" | "added" | "removed";
  text: string;
}

/** Past this many cells the table is not built, and the middle is one change. */
const CELL_LIMIT = 6_000_000;

/** The parts of `a` and `b` in order, as kept, removed (from `a`) and added (from `b`). */
function sequence(a: string[], b: string[]): Part[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail += 1;
  }
  const left = a.slice(head, a.length - tail);
  const right = b.slice(head, b.length - tail);
  const out: Part[] = a.slice(0, head).map((text) => ({ kind: "same", text }));

  const n = left.length;
  const m = right.length;
  if (n * m > CELL_LIMIT) {
    out.push(...left.map((text): Part => ({ kind: "removed", text })));
    out.push(...right.map((text): Part => ({ kind: "added", text })));
  } else if (n > 0 || m > 0) {
    // lengths[i][j]: the longest common subsequence of left[i..] and right[j..].
    const width = m + 1;
    const lengths = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        lengths[i * width + j] =
          left[i] === right[j]
            ? lengths[(i + 1) * width + j + 1]! + 1
            : Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (left[i] === right[j]) {
        out.push({ kind: "same", text: left[i]! });
        i += 1;
        j += 1;
      } else if (lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!) {
        out.push({ kind: "removed", text: left[i]! });
        i += 1;
      } else {
        out.push({ kind: "added", text: right[j]! });
        j += 1;
      }
    }
    for (; i < n; i += 1) out.push({ kind: "removed", text: left[i]! });
    for (; j < m; j += 1) out.push({ kind: "added", text: right[j]! });
  }

  out.push(...a.slice(a.length - tail).map((text): Part => ({ kind: "same", text })));
  return out;
}

/** Neighbouring parts of one kind as one part. */
function merged(parts: Part[]): Part[] {
  const out: Part[] = [];
  for (const part of parts) {
    const last = out[out.length - 1];
    if (last && last.kind === part.kind) last.text += part.text;
    else if (part.text) out.push({ ...part });
  }
  return out;
}

/**
 * A text as words, commands, single marks and the space between them, losing
 * nothing.
 *
 * Finer than "whatever is between spaces": in LaTeX a word is often glued to
 * a command or a brace, and `\proofed[]{Construction` becoming `Construction`
 * is a mark removed, not a word replaced.
 */
function words(text: string): string[] {
  return text.match(/\s+|\\[a-zA-Z]+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
}

/** A text as lines that keep their line ends. */
function lines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+/g) ?? [];
}

/**
 * How `after` differs from `before`.
 *
 * The `same` and `added` parts together are `after`, exactly; the `removed`
 * parts are what `before` had in between.
 */
export function textDiff(before: string, after: string): Part[] {
  const byLine = sequence(lines(before), lines(after));
  const out: Part[] = [];
  let at = 0;
  while (at < byLine.length) {
    const part = byLine[at]!;
    if (part.kind === "same") {
      out.push(part);
      at += 1;
      continue;
    }
    // A run of changed lines: what went and what came, compared word by word.
    let gone = "";
    let come = "";
    while (at < byLine.length && byLine[at]!.kind !== "same") {
      if (byLine[at]!.kind === "removed") gone += byLine[at]!.text;
      else come += byLine[at]!.text;
      at += 1;
    }
    if (!gone || !come) out.push({ kind: gone ? "removed" : "added", text: gone || come });
    else out.push(...sequence(words(gone), words(come)));
  }
  return merged(out);
}

/** How many stretches were added and removed. */
export function countChanges(parts: Part[]): { added: number; removed: number } {
  return {
    added: parts.filter((part) => part.kind === "added").length,
    removed: parts.filter((part) => part.kind === "removed").length,
  };
}
