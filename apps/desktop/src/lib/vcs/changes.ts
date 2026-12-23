/**
 * The changed files of a project's repository, as the History tab lists them
 * and offers them for a version (papertool wishes 21 and 22).
 */
import type { FileChange } from "../ipc";

/**
 * Extensions of what an author writes by hand. A version chooses these by
 * default; everything else — new data, pictures, exports — only when somebody
 * ticks it, so that a shared repository does not take in a folder of data by
 * accident.
 */
const TEXT = new Set([
  "tex",
  "bib",
  "sty",
  "cls",
  "bst",
  "bbx",
  "cbx",
  "def",
  "md",
  "txt",
  "toml",
]);

/** Whether a path is a text an author writes. */
export function isText(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 && TEXT.has(name.slice(dot + 1).toLowerCase());
}

/** The files a version records unless somebody chooses otherwise. */
export function chosenByDefault(changes: readonly FileChange[]): Set<string> {
  return new Set(
    changes
      .filter((change) => isText(change.path))
      .map((change) => change.path),
  );
}

/** Edits and deletions first, then what is new, each by path. */
export function ordered(changes: readonly FileChange[]): FileChange[] {
  const rank = (change: FileChange) => (change.kind === "added" ? 1 : 0);
  return [...changes].sort(
    (a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path),
  );
}

/** One line of a unified diff, by what it is. */
export interface DiffLine {
  kind: "added" | "removed" | "hunk" | "header" | "context";
  text: string;
}

/** A unified diff as lines to draw. */
export function diffLines(diff: string): DiffLine[] {
  const lines = diff.replace(/\n$/, "").split("\n");
  let inHunk = false;
  return lines.map((text) => {
    if (text.startsWith("@@")) {
      inHunk = true;
      return { kind: "hunk", text };
    }
    if (!inHunk) return { kind: "header", text };
    if (text.startsWith("+")) return { kind: "added", text };
    if (text.startsWith("-")) return { kind: "removed", text };
    return { kind: "context", text };
  });
}
