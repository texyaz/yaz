/**
 * Opening, in the browser, a link the Rust side built for "show in Zotero".
 *
 * On the web server the server's own opener would show Zotero to nobody, so
 * the link comes back to the page (see `Revealed` in `plugin_host.rs`).
 */

/**
 * Open a link the Rust side built for a reveal, in this browser.
 *
 * Only a `zotero://` link (which the person's own Zotero answers) or a web
 * page; anything else is dropped. The Rust side builds these from validated
 * keys, so this is a second fence rather than the first. An anchor rather than
 * `window.open`, so a `zotero://` link leaves no empty tab behind.
 */
export function openRevealed(link: string, doc: Document = document): boolean {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const web = url.protocol === "https:" || (url.protocol === "http:" && local);
  if (url.protocol !== "zotero:" && !web) return false;
  const anchor = doc.createElement("a");
  anchor.href = url.href;
  if (web) {
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }
  anchor.style.display = "none";
  doc.body.append(anchor);
  anchor.click();
  anchor.remove();
  return true;
}
