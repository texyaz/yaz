/**
 * The paper's tasks, from the papertool that serves this yaz.
 *
 * Where yaz runs behind the papertool's gate, the paper already has a task
 * list there, and the person is already signed in to it: the gate answers
 * `/papertool/api/v1/tasks` ("paper connect v1") on yaz's own origin, with the sign-in cookie, for the
 * paper whose folder the open project is in. So this needs no account, no
 * token and no "which list" — the three things a task service otherwise asks.
 *
 * In core and not a plugin, unlike the Todoist provider (ADR-0026): a plugin
 * reaches the network only through the capability broker, to hosts its
 * manifest names, and "whatever origin this page was served from" is not a
 * host a manifest can name. This talks to the server the page came from and
 * to nothing else, which is what the page itself already does.
 *
 * Absent on the desktop and behind any other server: `isReady` asks once and
 * is `false` wherever the route does not answer.
 */

import type { Task, TaskPatch, TaskProject, TaskProvider } from "@yaz/api";

/** Where the papertool answers on yaz's own origin (paper connect v1). */
export const CONNECT = "/papertool/api/v1";

/** A task as the gate sends it. */
interface Sent {
  id: string;
  title: string;
  done: boolean;
  due: string | null;
  description: string | null;
  parentId: string | null;
  created: string;
  milestone: boolean;
}

function toTask(sent: Sent): Task {
  return {
    id: sent.id,
    title: sent.title,
    done: sent.done,
    due: sent.due,
    priority: null,
    url: null,
    ...(sent.description ? { notes: sent.description } : {}),
    ...(sent.parentId ? { parentId: sent.parentId } : {}),
    created: sent.created,
  } as Task;
}

/**
 * The provider, for the project `root()` names at the time of each call.
 *
 * `fetcher` is the page's own `fetch` unless a test hands in another.
 */
/** The place in the text a task is about. */
export interface TaskSource {
  file: string;
  line?: number;
  quote: string;
}

/** The papertool's list, which can also remember where a task came from. */
export interface PapertoolTasks extends TaskProvider {
  createTaskAt(title: string, source: TaskSource): Promise<Task>;
}

export function papertoolTasks(
  root: () => string | null,
  fetcher: typeof fetch = (...args) => fetch(...args),
): PapertoolTasks {
  const url = (path = "") => {
    const project = root();
    if (!project) throw new Error("no project is open");
    return `${CONNECT}/tasks${path}?project=${encodeURIComponent(project)}`;
  };

  async function call<T>(target: string, init?: RequestInit): Promise<T> {
    const response = await fetcher(target, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      ...init,
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? `papertool answered ${response.status}`);
    }
    return (await response.json()) as T;
  }

  /** The paper's title, for the list's name; its id serves where it has none. */
  async function title(): Promise<string | null> {
    try {
      const project = root();
      if (!project) return null;
      const response = await fetcher(
        `${CONNECT}/paper?project=${encodeURIComponent(project)}`,
        { credentials: "same-origin", headers: { Accept: "application/json" } },
      );
      if (!response.ok) return null;
      const body = (await response.json()) as { title?: string | null };
      return body.title || null;
    } catch {
      return null;
    }
  }

  /** The paper the open project belongs to, or `null` where there is none. */
  async function paper(): Promise<TaskProject | null> {
    if (!root()) return null;
    try {
      const response = await fetcher(url(), {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      // Anything but the gate's own JSON is "not behind a papertool": another
      // server answers this path with its page, or not at all.
      if (!response.ok || !(response.headers.get("content-type") ?? "").includes("json")) {
        return null;
      }
      const body = (await response.json()) as { paper?: string };
      if (!body.paper) return null;
      return { id: body.paper, name: (await title()) ?? body.paper };
    } catch {
      return null;
    }
  }

  return {
    id: "papertool",
    nameKey: "tasks-provider-papertool",
    isReady: async () => (await paper()) !== null,
    // The paper is the list: there is nothing to choose.
    linkedProject: paper,
    link: async () => {},
    listProjects: async () => {
      const found = await paper();
      return found ? [found] : [];
    },
    createProject: async () => {
      throw new Error("a paper's task list is made in the papertool");
    },
    listTasks: async () => {
      const body = await call<{ tasks: Sent[] }>(url());
      // Open ones: a finished task is ticked off the list, as with any
      // provider, and stays readable in the papertool.
      return body.tasks.filter((task) => !task.done).map(toTask);
    },
    createTask: async (_list: string, title: string) =>
      toTask(await call<Sent>(url(), { method: "POST", body: JSON.stringify({ title }) })),
    createTaskAt: async (title: string, source: TaskSource) =>
      toTask(
        await call<Sent>(url(), { method: "POST", body: JSON.stringify({ title, source }) }),
      ),
    completeTask: async (taskId: string) => {
      await call<Sent>(url(`/${encodeURIComponent(taskId)}`), {
        method: "PATCH",
        body: JSON.stringify({ done: true }),
      });
    },
    updateTask: async (taskId: string, patch: TaskPatch) => {
      const body: Record<string, unknown> = {};
      if (patch.title !== undefined) body["title"] = patch.title;
      if (patch.notes !== undefined) body["description"] = patch.notes;
      if (patch.due !== undefined) body["due"] = patch.due;
      await call<Sent>(url(`/${encodeURIComponent(taskId)}`), {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    },
  };
}
