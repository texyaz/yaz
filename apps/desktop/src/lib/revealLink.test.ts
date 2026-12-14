/**
 * The page opens what the web server hands back for "show in Zotero", and
 * nothing else.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { openRevealed } from "./revealLink";

function clicks() {
  const seen: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    seen.push(this);
  });
  return seen;
}

afterEach(() => vi.restoreAllMocks());

describe("opening a revealed link", () => {
  it("hands a zotero:// link to the person's own Zotero, without a new tab", () => {
    const seen = clicks();
    expect(
      openRevealed(
        "zotero://open-pdf/groups/42/items/YEU5NIW2?annotation=Z5QQBSIE",
      ),
    ).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.href).toContain("zotero://open-pdf/groups/42/");
    expect(seen[0]!.target).toBe("");
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });

  it("opens a reader page in a new tab, without telling it where it came from", () => {
    const seen = clicks();
    expect(
      openRevealed(
        "https://paper.example/p/clp/literatur/lesen?datei=YEU5NIW2",
      ),
    ).toBe(true);
    expect(seen[0]!.target).toBe("_blank");
    expect(seen[0]!.rel).toBe("noopener noreferrer");
  });

  it("refuses anything else", () => {
    const seen = clicks();
    for (const bad of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "http://evil.example/",
      "data:text/html,<script>1</script>",
      "not a url",
    ]) {
      expect(openRevealed(bad), bad).toBe(false);
    }
    expect(seen).toHaveLength(0);
  });
});
