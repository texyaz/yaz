/**
 * `@tauri-apps/api/event`, for a yaz served to a browser (ADR-0030, ADR-0041).
 *
 * What Rust emits comes down one stream, `GET /api/events`, as server-sent
 * events. Read with `fetch` rather than `EventSource` so that the request can
 * carry the marker header every `/api` request needs. The stream is opened by
 * the first `listen` and kept open — reopened after a pause if it drops — for
 * as long as anybody listens.
 *
 * The server hands an event to the page that connected last, so one call of
 * a plugin's tool is answered once, by one page (ADR-0041).
 */
import { at } from "./base";
import { MARKER } from "./core";

export type UnlistenFn = () => void;

/** An event as Tauri hands it to a listener. */
export interface Event<T> {
  event: string;
  id: number;
  payload: T;
}

type Handler = (event: Event<unknown>) => void;

const handlers = new Map<string, Set<Handler>>();
let streaming = false;

/** The longest pause before the stream is opened again. */
const LONGEST_PAUSE = 30_000;

export function listen<T>(
  event: string,
  handler: (event: Event<T>) => void,
): Promise<UnlistenFn> {
  const set = handlers.get(event) ?? new Set<Handler>();
  set.add(handler as Handler);
  handlers.set(event, set);
  if (!streaming) void stream();
  return Promise.resolve(() => {
    set.delete(handler as Handler);
    if (set.size === 0) handlers.delete(event);
  });
}

/**
 * Split what has arrived into whole frames and what is still arriving.
 *
 * A frame ends at a blank line; its `data:` lines, joined, are one JSON
 * object `{event, payload}`. Comments (`: …`) are the server saying it is
 * still there, and carry nothing.
 */
export function framesIn(buffer: string): {
  events: { event: string; payload: unknown }[];
  rest: string;
} {
  const normalised = buffer.replace(/\r\n/g, "\n");
  const parts = normalised.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: { event: string; payload: unknown }[] = [];
  for (const part of parts) {
    const data = part
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) continue;
    try {
      const parsed = JSON.parse(data) as { event?: unknown; payload?: unknown };
      if (typeof parsed.event === "string") {
        events.push({ event: parsed.event, payload: parsed.payload });
      }
    } catch {
      // A frame that is not ours. Nothing to hand anybody.
    }
  }
  return { events, rest };
}

function deliver(event: string, payload: unknown): void {
  for (const handler of handlers.get(event) ?? []) {
    try {
      handler({ event, id: 0, payload });
    } catch (error) {
      console.error(`a listener for ${event} failed`, error);
    }
  }
}

/** Keep the stream open while anybody listens. */
async function stream(): Promise<void> {
  streaming = true;
  let pause = 1000;
  try {
    while (handlers.size > 0) {
      try {
        const response = await fetch(at("api/events"), { headers: MARKER });
        // Not signed in, or a server without the route: the next command
        // the page sends deals with the first, and retrying cannot fix the
        // second sooner than a pause does.
        if (response.ok && response.body) {
          pause = 1000;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const { events, rest } = framesIn(buffer);
            buffer = rest;
            for (const { event, payload } of events) deliver(event, payload);
          }
        }
      } catch {
        // The connection dropped: a server restart, a laptop lid. Try again.
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
      pause = Math.min(pause * 2, LONGEST_PAUSE);
    }
  } finally {
    streaming = false;
  }
}
