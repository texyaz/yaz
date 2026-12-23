/**
 * Files from the person's own machine, into the project.
 *
 * Over the web the project is on the server and the figures are on the
 * laptop; there is no other way for them to meet. On the desktop it is the
 * same picker and the same write, and simply quicker than a file manager.
 *
 * Every write resolves its path inside the root in Rust first
 * (`write_project_bytes`, ADR-0006), so a name the browser hands over cannot
 * put a file anywhere else. The checks here are only so that a refusal can
 * be said in a sentence rather than as an error from the far end.
 */
import { UPLOAD_LIMIT, writeProjectBytes } from "../ipc";

/** What an upload needs of a file: what `File` has. */
export interface Picked {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** How an upload went. */
export interface Uploaded {
  /** Project-relative paths written. */
  written: string[];
  /** Files left out, and why: a message key. */
  refused: {
    name: string;
    reason: "files-upload-too-large" | "files-upload-bad-name";
  }[];
}

/** Whether a name is one file name, and nothing that walks out of a folder. */
export function plainName(name: string): boolean {
  return (
    name.trim() !== "" &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("\0")
  );
}

/**
 * Write each file into `folder` (project-relative, `""` for the root), one
 * after the other. A file that is too large or badly named is left out and
 * named in the answer; a write that fails stops the upload with its error,
 * which says what went wrong better than anything here could.
 */
export async function uploadFiles(
  root: string,
  folder: string,
  files: readonly Picked[],
  write: typeof writeProjectBytes = writeProjectBytes,
): Promise<Uploaded> {
  const outcome: Uploaded = { written: [], refused: [] };
  for (const file of files) {
    if (!plainName(file.name)) {
      outcome.refused.push({
        name: file.name,
        reason: "files-upload-bad-name",
      });
      continue;
    }
    if (file.size > UPLOAD_LIMIT) {
      outcome.refused.push({
        name: file.name,
        reason: "files-upload-too-large",
      });
      continue;
    }
    const path = folder ? `${folder}/${file.name}` : file.name;
    await write(root, path, new Uint8Array(await file.arrayBuffer()));
    outcome.written.push(path);
  }
  return outcome;
}

/**
 * Ask the browser — or the webview — for files from this machine.
 *
 * An `<input type=file>`, because that is the one picker that browses the
 * machine the person is at. Resolves with nothing when the picker is closed.
 */
export function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.style.display = "none";
    const done = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => done([...(input.files ?? [])]));
    input.addEventListener("cancel", () => done([]));
    document.body.append(input);
    input.click();
  });
}

/** Whether a drag carries files from outside the page. */
export function carriesFiles(event: DragEvent): boolean {
  return [...(event.dataTransfer?.types ?? [])].includes("Files");
}
