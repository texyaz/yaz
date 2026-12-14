import { afterEach, describe, expect, it, vi } from "vitest";

import { offerDownload } from "./download";

describe("a download in the browser", () => {
  afterEach(() => vi.restoreAllMocks());

  it("clicks a link to the bytes, named as asked", async () => {
    const created = vi.fn(() => "blob:yaz/1");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });

    await expect(
      offerDownload("main.pdf", new Uint8Array([37, 80]), "application/pdf"),
    ).resolves.toBe(true);

    expect(clicked).toHaveLength(1);
    expect(clicked[0]!.download).toBe("main.pdf");
    expect(clicked[0]!.href).toBe("blob:yaz/1");
    const blob = (created.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toBe("application/pdf");
    expect(blob.size).toBe(2);
    // Gone from the page once clicked.
    expect(document.querySelector("a[download]")).toBeNull();
  });
});
