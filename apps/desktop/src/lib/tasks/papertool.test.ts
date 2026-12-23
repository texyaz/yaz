import { describe, expect, it } from "vitest";

import { papertoolTasks } from "./papertool";

/** A gate with one paper, answering as the papertool's does. */
function gate() {
  const tasks = [
    { id: "a", title: "Write", done: false, due: "2026-12-31", description: "Intro", parentId: null, created: "t", milestone: false },
    { id: "b", title: "Done", done: true, due: null, description: null, parentId: null, created: "t", milestone: false },
  ];
  const seen: { url: string; method: string; body: unknown }[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    seen.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : null });
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (!url.includes("project=%2Fpapers%2Fclp")) return json({ error: "unknown" }, 404);
    if (url.includes("/v1/paper?")) return json({ id: "clp", title: "CLP paper" });
    if ((init?.method ?? "GET") === "GET") return json({ paper: "clp", tasks });
    return json({ ...tasks[0], ...(JSON.parse(init!.body as string) as object) });
  }) as unknown as typeof fetch;
  return { fetcher, seen };
}

describe("the papertool's tasks", () => {
  it("lists the open paper's open tasks, with no list to choose", async () => {
    const { fetcher } = gate();
    const provider = papertoolTasks(() => "/papers/clp", fetcher);
    expect(await provider.isReady()).toBe(true);
    expect(await provider.linkedProject()).toEqual({ id: "clp", name: "CLP paper" });
    const listed = await provider.listTasks("clp");
    expect(listed.map((task) => task.id)).toEqual(["a"]);
    expect(listed[0]).toMatchObject({ title: "Write", due: "2026-12-31", notes: "Intro" });
  });

  it("is not ready where no papertool answers, or the paper is not shared", async () => {
    const { fetcher } = gate();
    expect(await papertoolTasks(() => "/papers/other", fetcher).isReady()).toBe(false);
    expect(await papertoolTasks(() => null, fetcher).isReady()).toBe(false);
    const page = (async () =>
      new Response("<html>", { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    expect(await papertoolTasks(() => "/papers/clp", page).isReady()).toBe(false);
  });

  it("ticks a task off and changes it through the paper's own routes", async () => {
    const { fetcher, seen } = gate();
    const provider = papertoolTasks(() => "/papers/clp", fetcher);
    await provider.completeTask("a");
    await provider.updateTask!("a", { notes: "More", due: null });
    await provider.createTask("clp", "New");
    await provider.createTaskAt("Fix", { file: "a.tex", line: 3, quote: "this" });
    expect(seen.map((call) => [call.method, call.url.split("?")[0], call.body])).toEqual([
      ["PATCH", "/papertool/api/v1/tasks/a", { done: true }],
      ["PATCH", "/papertool/api/v1/tasks/a", { description: "More", due: null }],
      ["POST", "/papertool/api/v1/tasks", { title: "New" }],
      ["POST", "/papertool/api/v1/tasks", { title: "Fix", source: { file: "a.tex", line: 3, quote: "this" } }],
    ]);
  });
});
