# 0041 — The web server carries files both ways, and events to one page

- **Status:** Proposed
- **Date:** 2026-12-14
- **Supersedes:** —
- **Amends:** [0030 — A web server hosts the same commands](0030-a-web-server-hosts-the-same-commands)

## Context

[ADR-0030](0030-a-web-server-hosts-the-same-commands) put the desktop's
commands behind `yaz-web` and wrote down what that left out. Used every day
from a laptop, three of those gaps turn out to be the ones that matter:

- **Nothing reaches the laptop.** The PDF is drawn in the page, but there was
  no way to keep it, and no way to take the project's sources away to hand in
  or send on. The person's own disk is the one place the browser can write,
  and nothing wrote there.
- **Nothing reaches the server from the laptop.** A figure made on the laptop
  had no way into the project, short of a second tool.
- **Nothing travels from Rust to the page.** The one event yaz emits — an
  agent calling a plugin's MCP tool — was never delivered, so every such call
  waited for its timeout and failed.

And one the record named as "the obvious next step": bytes crossed as JSON
arrays of numbers, four times their size, in both directions.

## Decision

**Bytes cross as bytes; a file can leave and enter the project; and what Rust
emits is streamed to the page that connected last.**

- **A command that answers with bytes answers with a raw response**
  (`tauri::ipc::Response`): `read_artefact`, `read_project_bytes` and the new
  `project_archive`. The desktop's IPC hands the page an `ArrayBuffer`, the
  server a binary body. **A command that takes bytes takes a raw request**:
  the bytes are the body and the other arguments are `yaz-…` headers,
  percent-encoded (`write_project_bytes`, `save_bytes_as`). `yaz-web` passes
  an `application/octet-stream` body through as such, with only the `yaz-…`
  headers, so a command never sees a cookie. Still one handler, still no
  second dispatcher.
- **Handing a file to the person is a host module, `@yaz-host/download`**, as
  sign-in and the start-up address are. In the web build it is a browser
  download of a `Blob`. On the desktop it is the system's save dialog, opened
  in Rust by `save_bytes_as`: the destination is chosen in that dialog and
  never named by the webview, because a command that wrote where the page
  said would be a write anywhere for any script in it
  ([ADR-0006](0006-plugin-runtime-and-capabilities)). The server has no dialog
  and refuses that command.
- **The project as a zip** is `project_archive(root)`, built in memory under
  a limit (512 MiB before compression), every entry under the project's folder
  name, without `build/`, dot-folders and symbolic links. It is a command,
  not a route of its own, so it passes exactly the checks every command does.
- **Files come in through the file list**: a picker (`<input type=file>`, the
  one picker that browses the person's machine) and a drop on a row or below
  the rows. Each is `write_project_bytes` into the folder aimed at, refused in
  Rust beyond 50 MiB or outside the root. A file of the same name is replaced.
- **Events go down `GET /api/events`**, a stream of server-sent events behind
  the same checks as `/api/invoke` — the page reads it with `fetch`, not
  `EventSource`, so that it can send the marker header. The server listens for
  each event yaz emits and writes it as `{"event", "payload"}`. **An event goes
  to one page, the one that connected last and is still connected.** The one
  event there is is a request that one window answers; sent to every page, a
  plugin's tool would run once per open tab.
- **In the web build, five default shortcuts change** (`@yaz-host/keys`):
  Ctrl+Shift+N, P, Q, K and M are kept by browsers for private windows,
  quitting, profiles and consoles, and never reach a page. They become
  Ctrl+Alt with a letter that is no AltGr character on a German keyboard. The
  desktop keeps its defaults.

## Consequences

- A PDF, a project and a figure move between the laptop and the server without
  a second tool, and a plugin's MCP tool answers over the web.
- The desktop gains the same three things through the same menu entries, with
  a save dialog where the browser has a download.
- `write_project_bytes` changed shape: its arguments are headers and its
  contents the body. Its only callers are `ipc.ts` and through it the plugin
  API, which did not change.
- With several pages open, which one answers an agent depends on which was
  opened last — the same rule a person would guess, and not one that knows
  which project the agent means. A page whose project has no such tool
  answers with an error, which is better than a silent timeout.
- A zip is built whole in memory before it is sent. The limit bounds that; a
  streamed archive would remove it and is not needed for a paper.
- Dropping files is a web feature in practice: the desktop window takes a
  drop of files for itself before the page sees it. The picker works on both.

## Alternatives considered

- **A route of its own, `GET /api/project.zip`**, which a link could point at
  and the browser would save while it streams. It needs its own copy of every
  check a command already passes, and a link cannot send the marker header,
  so it would be the one `/api` route let in without it. A command answered
  with raw bytes needs neither.
- **Writing the desktop's download through the dialog plugin's JavaScript
  `save()` and a command that writes to a path.** The path would come from the
  webview, which is the hole ADR-0006 exists to keep shut.
- **`EventSource`, and a WebSocket per page.** `EventSource` cannot send a
  header, and a second WebSocket is a second protocol for a one-way stream.
- **Every event to every page.** Right for a notification, wrong for the one
  event there is: a tool that writes would write once per tab.
