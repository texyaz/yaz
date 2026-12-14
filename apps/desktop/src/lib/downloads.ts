/**
 * What a file handed to the person is called.
 *
 * Kept apart from the component that offers it, so that the names are
 * decided in one place and can be checked without a window.
 */

/** The last part of a path, by either separator. */
function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part !== "");
  return parts[parts.length - 1] ?? "";
}

/**
 * The name of the PDF on screen: the opened file's own name, or the entry
 * document's with `.pdf` for the compile's output — `main.tex` gives
 * `main.pdf`, which is what the engine wrote.
 */
export function pdfName(entry: string, opened: string | null): string {
  if (opened) return baseName(opened) || "document.pdf";
  const stem = baseName(entry).replace(/\.[^.]*$/, "");
  return `${stem || "document"}.pdf`;
}

/** The name of a project's archive: its folder's name with `.zip`. */
export function archiveName(root: string): string {
  return `${baseName(root) || "project"}.zip`;
}
