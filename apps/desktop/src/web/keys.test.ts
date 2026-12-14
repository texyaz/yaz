/**
 * The shortcuts of the web build: none of them may be a key the browser
 * keeps, and replacing five must not make two fight.
 */
import { describe, expect, it } from "vitest";

import {
  DECLARED_SHORTCUTS,
  SHORTCUTS,
  conflicts,
  forHost,
  normalise,
  resolve,
} from "../lib/keys/registry";
import { BROWSER_KEEPS, HOST_KEYS } from "./keys";

describe("the web build's shortcuts", () => {
  const web = forHost(DECLARED_SHORTCUTS, HOST_KEYS);

  it("binds no key a browser keeps for itself", () => {
    const kept = new Set(BROWSER_KEEPS.map(normalise));
    for (const shortcut of web) {
      expect(kept.has(normalise(shortcut.keys)), shortcut.id).toBe(false);
    }
  });

  it("binds nothing twice", () => {
    const resolved = resolve({ disabledSuites: [], overrides: {} }).map(
      (shortcut) => ({
        ...shortcut,
        binding: web.find((w) => w.id === shortcut.id)!.keys,
      }),
    );
    expect([...conflicts(resolved).keys()]).toEqual([]);
  });

  it("replaces only commands that exist", () => {
    const ids = new Set(DECLARED_SHORTCUTS.map((shortcut) => shortcut.id));
    for (const id of Object.keys(HOST_KEYS))
      expect(ids.has(id as never), id).toBe(true);
  });

  it("leaves the desktop's defaults as they were declared", () => {
    // This test runs with the desktop's `@yaz-host/keys`, which replaces none.
    expect(SHORTCUTS).toEqual(DECLARED_SHORTCUTS);
  });

  it("avoids the letters AltGr types on a German keyboard", () => {
    for (const keys of Object.values(HOST_KEYS)) {
      expect(keys).not.toMatch(/^Mod-Alt-[qem237890]$/i);
    }
  });
});
