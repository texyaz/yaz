import { describe, expect, it, vi } from "vitest";

import { UPLOAD_LIMIT } from "../ipc";
import { plainName, uploadFiles } from "./upload";

function file(name: string, size = 3) {
  return {
    name,
    size,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  };
}

describe("uploading files into the project", () => {
  it("writes each file into the folder aimed at", async () => {
    const write = vi.fn(async () => {});
    const outcome = await uploadFiles(
      "/thesis",
      "images",
      [file("a.png"), file("b.pdf")],
      write,
    );
    expect(outcome).toEqual({
      written: ["images/a.png", "images/b.pdf"],
      refused: [],
    });
    expect(write).toHaveBeenCalledWith(
      "/thesis",
      "images/a.png",
      new Uint8Array([1, 2, 3]),
    );
  });

  it("writes at the root without a leading slash", async () => {
    const write = vi.fn(async () => {});
    await uploadFiles("/thesis", "", [file("a.png")], write);
    expect(write).toHaveBeenCalledWith(
      "/thesis",
      "a.png",
      expect.any(Uint8Array),
    );
  });

  it("leaves out a file too large, and says so, rather than failing the rest", async () => {
    const write = vi.fn(async () => {});
    const outcome = await uploadFiles(
      "/thesis",
      "",
      [file("huge.mov", UPLOAD_LIMIT + 1), file("small.png")],
      write,
    );
    expect(outcome.written).toEqual(["small.png"]);
    expect(outcome.refused).toEqual([
      { name: "huge.mov", reason: "files-upload-too-large" },
    ]);
  });

  it("refuses a name that walks out of the folder", async () => {
    const write = vi.fn(async () => {});
    const outcome = await uploadFiles(
      "/thesis",
      "",
      [file("../x"), file(".."), file("a\\b")],
      write,
    );
    expect(write).not.toHaveBeenCalled();
    expect(outcome.refused).toHaveLength(3);
  });

  it("knows a plain name", () => {
    expect(plainName("figure 1.png")).toBe(true);
    expect(plainName(".latexmkrc")).toBe(true);
    expect(plainName("")).toBe(false);
    expect(plainName("a/b")).toBe(false);
  });
});
