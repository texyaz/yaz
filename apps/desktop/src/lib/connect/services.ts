/**
 * The papertool as one connection (paper connect v1, `/v1/services`).
 *
 * yaz works on its own, with its own plug-ins. Where it is served by a
 * papertool, what is already set up there for the paper (its tasks, the
 * venue's formalities, the authors' styles, its literature) can be used
 * directly, and each service is switched: from the papertool, or yaz's own.
 */

import { CONNECT } from "../tasks/papertool";

export type ServiceId = "tasks" | "formalities" | "styles" | "literature" | "notes";

export interface Service {
  id: ServiceId;
  /** Set up in the papertool and served. */
  ready: boolean;
  /** The papertool's own short text on its state, for display. */
  state: string;
  /** The page in the papertool where it is set up, if it named one. */
  settings: string | null;
  /** Files the papertool writes into the project for it. */
  files: string[];
}

export interface Papertool {
  paper: { id: string; title: string; url: string | null };
  user: { name: string; login: string };
  services: Service[];
}

const IDS: readonly ServiceId[] = ["tasks", "formalities", "styles", "literature", "notes"];

/** A link the papertool sent, kept only if it is a web address. */
function link(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value, globalThis.location?.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Read the answer; `null` for anything that is not one. */
export function readServices(body: unknown): Papertool | null {
  if (!body || typeof body !== "object") return null;
  const sent = body as Record<string, unknown>;
  const paper = (sent["paper"] ?? null) as Record<string, unknown> | null;
  if (!paper || typeof paper["id"] !== "string" || !Array.isArray(sent["services"])) return null;
  const user = (sent["user"] ?? {}) as Record<string, unknown>;
  return {
    paper: {
      id: paper["id"],
      title: typeof paper["title"] === "string" && paper["title"] ? paper["title"] : paper["id"],
      url: link(paper["url"]),
    },
    user: {
      name: typeof user["name"] === "string" ? user["name"] : "",
      login: typeof user["login"] === "string" ? user["login"] : "",
    },
    services: (sent["services"] as Record<string, unknown>[])
      .filter((each) => each && IDS.includes(each["id"] as ServiceId))
      .map((each) => ({
        id: each["id"] as ServiceId,
        ready: each["ready"] === true,
        state: typeof each["state"] === "string" ? each["state"] : "",
        settings: link(each["settings"]),
        files: Array.isArray(each["files"])
          ? each["files"].filter((file): file is string => typeof file === "string")
          : [],
      })),
  };
}

/** Ask the papertool this yaz is served by; `null` where there is none. */
export async function askServices(
  project: string,
  language = "en",
  fetcher: typeof fetch = (...args) => fetch(...args),
): Promise<Papertool | null> {
  try {
    const response = await fetcher(`${CONNECT}/services?project=${encodeURIComponent(project)}&locale=${language.startsWith("de") ? "de" : "en"}`, {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("json")) return null;
    return readServices(await response.json());
  } catch {
    return null;
  }
}

/** Which services somebody switched to yaz's own. Kept in this browser. */
const KEY = "yaz.papertool.own";

export function ownServices(): ServiceId[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is ServiceId => IDS.includes(id)) : [];
  } catch {
    return [];
  }
}

export function storeOwnServices(own: readonly ServiceId[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(own));
  } catch {
    /* Private browsing: the choice lasts as long as the page. */
  }
}
