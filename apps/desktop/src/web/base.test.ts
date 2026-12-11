import { describe, expect, it } from "vitest";
import { at, base } from "./base";

describe("the server's addresses, relative to the page", () => {
  it("are at the root for a server of its own", () => {
    expect(base("https://yaz.example.org/")).toBe("/");
    expect(base("https://yaz.example.org/?project=%2Fwork%2Fpaper")).toBe("/");
    expect(at("api/web/info", "http://localhost:4173/")).toBe("/api/web/info");
  });

  it("are under the space for a server behind the door", () => {
    const page = "https://yaz.example.org/paper/?project=%2Fwork%2Fpaper";
    expect(base(page)).toBe("/paper/");
    expect(at("api/invoke/open_project", page)).toBe(
      "/paper/api/invoke/open_project",
    );
    expect(at("api/collab/link", page)).toBe("/paper/api/collab/link");
  });
});
