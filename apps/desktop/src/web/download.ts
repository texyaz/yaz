/**
 * Hand a file to the person, for a yaz served to a browser (ADR-0030).
 *
 * Stands in for `src/lib/download.ts`. The file is on the server and the
 * person is at the browser, so it becomes an ordinary download: the browser
 * decides where it goes, as it does for every other site.
 */

/**
 * Offer `bytes` as a file called `name`. Always true: what the browser then
 * does with a download is between it and the person.
 */
export async function offerDownload(
  name: string,
  bytes: Uint8Array,
  type: string,
): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: a browser may still be reading the object when `click`
  // returns, and a revoked address is a download of nothing.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
