import { describe, expect, it } from "vitest";

import { archiveName, pdfName } from "./downloads";

describe("what a download is called", () => {
  it("names the compiled PDF after the entry document", () => {
    expect(pdfName("main.tex", null)).toBe("main.pdf");
    expect(pdfName("chapters/thesis.tex", null)).toBe("thesis.pdf");
    expect(pdfName("", null)).toBe("document.pdf");
  });

  it("keeps an opened PDF's own name", () => {
    expect(pdfName("main.tex", "old/submitted.pdf")).toBe("submitted.pdf");
  });

  it("names the archive after the project folder", () => {
    expect(archiveName("/home/me/paper")).toBe("paper.zip");
    expect(archiveName("/home/me/paper/")).toBe("paper.zip");
    expect(archiveName("C:\\work\\thesis")).toBe("thesis.zip");
    expect(archiveName("/")).toBe("project.zip");
  });
});
