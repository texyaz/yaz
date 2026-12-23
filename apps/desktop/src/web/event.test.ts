/**
 * The web build's `listen`: what Rust emits, read off `/api/events`
 * (ADR-0041). The part worth checking is the framing — a frame split across
 * two reads must still arrive once and whole.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { framesIn, listen } from "./event";

describe("reading the event stream", () => {
  it("takes whole frames and keeps the rest for later", () => {
    const { events, rest } = framesIn(
      ': connected\n\ndata: {"event":"mcp://invoke","payload":{"id":"1"}}\n\ndata: {"ev',
    );
    expect(events).toEqual([{ event: "mcp://invoke", payload: { id: "1" } }]);
    expect(rest).toBe('data: {"ev');
  });

  it("ignores comments and frames that are not ours", () => {
    expect(framesIn(": still here\n\ndata: nonsense\n\n").events).toEqual([]);
  });

  it("reads CRLF line ends as well", () => {
    expect(framesIn('data: {"event":"a","payload":1}\r\n\r\n').events).toEqual([
      { event: "a", payload: 1 },
    ]);
  });
});

describe("listen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("delivers an event split across two reads, once", async () => {
    const encoder = new TextEncoder();
    const chunks = [
      ': connected\n\ndata: {"event":"mcp://invoke",',
      '"payload":{"id":"7"}}\n\n',
    ];
    const fetched = vi.fn(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          // Left open, as the server leaves it.
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });
    vi.stubGlobal("fetch", fetched);

    const seen: unknown[] = [];
    const unlisten = await listen<{ id: string }>("mcp://invoke", (event) => {
      seen.push(event.payload);
    });
    await vi.waitFor(() => expect(seen).toEqual([{ id: "7" }]));

    const [url, request] = fetched.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/events");
    expect((request.headers as Record<string, string>)["x-yaz-web"]).toBe("1");
    unlisten();
  });
});
