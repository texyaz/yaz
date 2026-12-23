import { describe, expect, it } from "vitest";

import { askServices, readServices } from "./services";

const answer = {
  version: 1,
  paper: { id: "clp", title: "CLP", url: "https://example.org/p/clp" },
  user: { name: "M", login: "m" },
  services: [
    { id: "tasks", ready: true, state: "2 offen", routes: ["v1/tasks"], settings: "https://example.org/p/clp/tasks" },
    { id: "formalities", ready: false, state: "kein Ziel eingetragen", settings: "javascript:alert(1)" },
    { id: "literature", ready: true, state: "ok", files: ["references.bib", 3] },
    { id: "something-new", ready: true, state: "" },
  ],
};

describe("the papertool's services", () => {
  it("reads what is offered, and keeps only web links", () => {
    const read = readServices(answer)!;
    expect(read.paper.title).toBe("CLP");
    expect(read.services.map((each) => [each.id, each.ready, each.settings])).toEqual([
      ["tasks", true, "https://example.org/p/clp/tasks"],
      ["formalities", false, null],
      ["literature", true, null],
    ]);
    expect(read.services[2]!.files).toEqual(["references.bib"]);
  });

  it("is nothing where no papertool answers", async () => {
    expect(readServices({ services: [] })).toBeNull();
    const page = (async () =>
      new Response("<html>", { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    expect(await askServices("/p", "en", page)).toBeNull();
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await askServices("/p", "en", down)).toBeNull();
  });
});
