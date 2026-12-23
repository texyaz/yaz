/**
 * Hand a file to the person, for the desktop build: the system's save dialog.
 *
 * The web build aliases `@yaz-host/download` to `src/web/download.ts`, which
 * makes a browser download of it instead. Either way a component asks for the
 * file to be offered and does not ask which build it is in (ADR-0030).
 */
import { saveBytesAs } from "./ipc";

/**
 * Offer `bytes` as a file called `name`. Whether it was kept: false when the
 * dialog was cancelled.
 */
export async function offerDownload(
  name: string,
  bytes: Uint8Array,
  _type: string,
): Promise<boolean> {
  return (await saveBytesAs(name, bytes)) !== null;
}
