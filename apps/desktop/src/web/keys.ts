/**
 * Shortcuts a browser keeps for itself, and what yaz ships in their place.
 *
 * Stands in for `src/lib/keys/hostKeys.ts` in the web build. A browser never
 * shows a page some key combinations at all — Ctrl+Shift+N opens a private
 * window, Ctrl+Shift+Q quits Chrome on Linux, Ctrl+Shift+M switches profiles,
 * Ctrl+Shift+P opens a private window in Firefox, Ctrl+Shift+K its console —
 * so a default on one of them is a shortcut that does something else.
 *
 * The replacements are Ctrl+Alt with a letter, which browsers leave to the
 * page. Not every letter: on a German keyboard Ctrl+Alt is AltGr, and AltGr+Q
 * is `@`, AltGr+E `€`, AltGr+M `µ` — a shortcut there would eat a character
 * somebody is typing. The desktop keeps its defaults; a person may rebind any
 * of these in settings either way.
 */
import type { CommandId } from "../lib/keys/registry";

/** A default binding the browser takes, replaced, by command. */
export const HOST_KEYS: Partial<Record<CommandId, string>> = {
  // Ctrl+Shift+P: a private window in Firefox.
  "navigate.commands": "Mod-Alt-p",
  // Ctrl+Shift+N: a private window in every browser.
  "format.clear": "Mod-Alt-n",
  // Ctrl+Shift+M: Chrome's and Edge's profile menu. X, because AltGr+M is µ.
  "format.monospace": "Mod-Alt-x",
  // Ctrl+Shift+K: Firefox's console. S for small capitals.
  "format.smallCaps": "Mod-Alt-s",
  // Ctrl+Shift+Q: quits Chrome on Linux. O for quote, because AltGr+Q is @.
  "format.quote": "Mod-Alt-o",
};

/** The keys a browser keeps, which no default may be. */
export const BROWSER_KEEPS: readonly string[] = [
  "Mod-Shift-n",
  "Mod-Shift-p",
  "Mod-Shift-q",
  "Mod-Shift-k",
  "Mod-Shift-m",
  "Mod-n",
  "Mod-t",
  "Mod-w",
];
