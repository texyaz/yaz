/**
 * Where the server's own addresses are, for a yaz served to a browser.
 *
 * A yaz web server is usually at the root of its address. Behind the door to
 * several spaces (ADR-0036) it is at `/<space>/`, and its commands and its
 * collaboration link are under that too. The page never needs to know which:
 * its addresses are relative to the page it is.
 *
 * `/auth/...` is the exception and stays where it is: whoever asks who is
 * there, a server or the door before it, answers at the root.
 */

/** The path of the folder the page is in, with a slash at both ends. */
export function base(page: string = document.baseURI): string {
  return new URL(".", page).pathname;
}

/** A server address such as `api/web/info`, under wherever the page is. */
export function at(path: string, page?: string): string {
  return base(page) + path;
}
