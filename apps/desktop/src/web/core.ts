/**
 * `@tauri-apps/api/core`, for a yaz served to a browser (ADR-0030).
 *
 * The web build aliases the Tauri module to this file, so `ipc.ts` and every
 * caller of it are the same code in both builds. What changes is only how a
 * command crosses: a `fetch` to the yaz web server instead of the webview's
 * IPC channel. The server hands it to the same Rust handler, so arguments and
 * results have the same shape, and a failure rejects with the same value.
 */

import { at } from "./base";

/** The header the server requires, which another origin cannot send unasked. */
export const MARKER = { "x-yaz-web": "1" };

/** What Tauri's `invoke` takes besides the arguments. */
export interface InvokeOptions {
  headers?: Record<string, string>;
}

/**
 * Run a command on the server.
 *
 * Arguments are JSON, as on the desktop — or, for a command that takes bytes,
 * the bytes themselves with the rest of its arguments in `options.headers`,
 * as Tauri carries a raw request. They cross as the body, not as a JSON array
 * of numbers four times their size.
 */
export async function invoke<T>(
  command: string,
  args: Record<string, unknown> | Uint8Array | ArrayBuffer = {},
  options: InvokeOptions = {},
): Promise<T> {
  const raw = args instanceof Uint8Array || args instanceof ArrayBuffer;
  const response = await fetch(
    at(`api/invoke/${encodeURIComponent(command)}`),
    {
      method: "POST",
      headers: {
        ...options.headers,
        "content-type": raw ? "application/octet-stream" : "application/json",
        ...MARKER,
      },
      body: raw ? (args as BodyInit) : JSON.stringify(args),
    },
  );

  if (response.status === 401) {
    // A server that asks who is there (ADR-0033), and a session that ended:
    // sign in again and come back to this page.
    location.assign(
      `/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`,
    );
    throw "401 not signed in";
  }
  if (response.status === 422) {
    // The command's own error, exactly as Tauri would have rejected with it.
    throw await response.json();
  }
  if (!response.ok) {
    throw `${response.status} ${await response.text()}`;
  }

  if (response.headers.get("content-type")?.startsWith("application/json")) {
    return (await response.json()) as T;
  }
  return new Uint8Array(await response.arrayBuffer()) as T;
}

/** What the server says about the machine it runs on. */
export async function serverInfo(): Promise<{ home: string }> {
  const response = await fetch(at("api/web/info"), { headers: MARKER });
  if (!response.ok) throw `${response.status} ${await response.text()}`;
  return (await response.json()) as { home: string };
}
