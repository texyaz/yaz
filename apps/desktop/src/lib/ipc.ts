/**
 * Typed wrappers over the Tauri command surface.
 *
 * Everything privileged lives behind these calls: the Rust process is the
 * security boundary (ADR-0006), and it owns the filesystem, compilation and
 * indexing. The editor buffer deliberately does *not* round-trip through here —
 * putting IPC on the keystroke path would break the latency budget in ADR-0015.
 */

import { invoke } from "@tauri-apps/api/core";
import { openRevealed } from "./revealLink";

/** A file inside the open project. */
export interface ProjectFile {
  relativePath: string;
  isEntry: boolean;
  /**
   * What sort of file it is, as the scan classified it.
   *
   * Sent rather than worked out here so that the extension lists live in one
   * place — the walk already has the name in hand, and a second list in the
   * frontend would be a second list to keep right.
   */
  kind: "tex" | "bib" | "style" | "pdf" | "image" | "build" | "other";
  /** Left out by `.gitignore` or by `hide` in `yaz.toml`. */
  ignored?: boolean;
}

/** The open project, as the backend sees it. */
export interface ProjectInfo {
  root: string;
  entry: string;
  files: ProjectFile[];
  /** The folders `.gitignore` or `hide` leave out, with what is in them. */
  ignoredDirectories?: string[];
  /**
   * Every folder in the project, including the ones holding nothing.
   *
   * Sent separately because a folder is not a file. The list needs them to
   * exist in their own right: a folder that is only the prefix of something
   * inside it cannot be created, cannot be empty, and disappears the moment
   * its last file is deleted.
   */
  directories: string[];
}

/** A diagnostic parsed out of the engine log. */
export interface CompileDiagnostic {
  severity: "error" | "warning" | "info";
  message: string;
  file: string | null;
  line: number | null;
}

/** The outcome of a compile. */
export interface CompileResult {
  /**
   * Whether a usable PDF exists. Not the inverse of "has errors" — LaTeX
   * frequently emits both a diagnostic storm and a perfectly good document.
   */
  succeeded: boolean;
  /** Absolute path to the PDF, when one was produced. */
  pdfPath: string | null;
  /** Absolute path to the SyncTeX database, which inverse search reads. */
  synctexPath: string | null;
  diagnostics: CompileDiagnostic[];
  /** Which engine ran, e.g. `tectonic` or `system:pdflatex`. */
  engineId: string;
  elapsedMs: number;
}

/** Open a directory as a project and list the files worth showing. */
export function openProject(root: string): Promise<ProjectInfo> {
  return invoke<ProjectInfo>("open_project", { root });
}

/** Read a project-relative file as text. */
export function readFile(root: string, relativePath: string): Promise<string> {
  return invoke<string>("read_file", { root, relativePath });
}

/** Write a project-relative file. */
export function writeFile(
  root: string,
  relativePath: string,
  contents: string,
): Promise<void> {
  return invoke<void>("write_file", { root, relativePath, contents });
}

/** Compile the project's entry document. */
export function compile(root: string): Promise<CompileResult> {
  return invoke<CompileResult>("compile_project", { root });
}

/** Whether the server has compiled this project since it started. */
export function compileIsWarm(root: string): Promise<boolean> {
  return invoke<boolean>("compile_is_warm", { root });
}

/** Whether the next compile first fetches the TeX files it needs. */
export function compileFetchesFirst(): Promise<boolean> {
  return invoke<boolean>("compile_fetches_first");
}

/** What an earlier compile left in the project for its entry document. */
export interface ExistingBuild {
  /** Absolute path to the PDF, as a compile names it. */
  pdfPath: string;
  /** The same file as the file list names it. */
  pdfRelativePath: string;
  /** Absolute path to the SyncTeX database beside it, when there is one. */
  synctexPath: string | null;
  /** Whether a source file has changed since the PDF was written. */
  stale: boolean;
}

/** The build output a previous compile left, without compiling. */
export function existingBuild(root: string): Promise<ExistingBuild | null> {
  return invoke<ExistingBuild | null>("existing_build", { root });
}

/** An engine the user could pick, and whether they actually can. */
export interface EngineInfo {
  /** Stable identifier, e.g. `tectonic` or `system:xelatex`. */
  id: string;
  /** Display label. Engine binary names are not translated. */
  label: string;
  available: boolean;
  /** Message key explaining why not, when unavailable. */
  unavailableReasonKey: string | null;
  /**
   * The source language this engine compiles.
   *
   * The engines are **not** interchangeable. Tectonic and the system engines are
   * two ways to typeset the same `.tex`; Typst is a different language whose
   * projects are `.typ`. Picking one whose language does not match the project
   * is refused by the backend, so the picker groups by this rather than
   * presenting a flat list.
   */
  language: "latex" | "typst";
}

/** Per-project settings, as persisted in `yaz.toml`. */
/** `[document]` in `yaz.toml`. */
export interface DocumentMetadata {
  title?: string;
  authors?: string[];
  date?: string;
  language?: string;
}

export interface ProjectSettings {
  engineId: string | null;
  entry: string | null;
  /** The stored pane arrangement, or null for a project not yet arranged. */
  workspace: string | null;
  /**
   * Where pictures brought into the document are kept, relative to the root.
   *
   * Already defaulted by the backend, so this is never empty: a field showing
   * nothing for "the default" invites somebody to type the default in by hand
   * and believe they have changed something.
   */
  images: string;
  /** `[document]` in `yaz.toml`: a fallback for what the LaTeX does not say. */
  document: DocumentMetadata | null;
}

/**
 * Every engine yaz knows about, available or not.
 *
 * Unavailable ones are listed rather than hidden, because "Tectonic is not in
 * this build" is actionable and its silent absence is not.
 */
export function listEngines(): Promise<EngineInfo[]> {
  return invoke<EngineInfo[]>("list_engines");
}

/**
 * A LaTeX distribution the user pointed yaz at, beyond what `PATH` finds.
 *
 * Registered explicitly rather than only discovered on `PATH`, because a
 * system TeX distribution is routinely not on `PATH` at all — the common case
 * on Windows.
 */
export interface LatexInstall {
  /** The directory containing the engine binaries. */
  path: string;
  /** Engine/driver binaries found there: `xelatex`, `pdflatex`, `latexmk`, ... */
  engines: string[];
  /** First line of `--version` output, for display only. */
  version: string | null;
}

/** Every LaTeX install the user has registered. */
export function getLatexInstalls(): Promise<LatexInstall[]> {
  return invoke<LatexInstall[]>("get_latex_installs");
}

/**
 * Probe conventional install locations for a LaTeX distribution.
 *
 * Only ever called from a user action — never at startup, for the same
 * reason {@link listEngines} is not called until the settings dialog opens.
 */
export function scanLatexInstalls(): Promise<LatexInstall[]> {
  return invoke<LatexInstall[]>("scan_latex_installs");
}

/** Register a directory as a LaTeX install, once it is shown to provide one. */
export function addLatexInstall(path: string): Promise<LatexInstall> {
  return invoke<LatexInstall>("add_latex_install", { path });
}

/** Forget a registered install. Does not touch the LaTeX distribution itself. */
export function removeLatexInstall(path: string): Promise<void> {
  return invoke("remove_latex_install", { path });
}

/**
 * Re-probe a registered install on demand, to drive its status dot.
 *
 * `null` means it no longer provides anything at that path.
 */
export function verifyLatexInstall(path: string): Promise<LatexInstall | null> {
  return invoke<LatexInstall | null>("verify_latex_install", { path });
}

/** Read the project's persisted settings. */
export function getProjectSettings(root: string): Promise<ProjectSettings> {
  return invoke<ProjectSettings>("get_project_settings", { root });
}

/** Persist the engine choice, writing `yaz.toml` into the project. */
export function setProjectEngine(
  root: string,
  engineId: string,
): Promise<void> {
  return invoke<void>("set_project_engine", { root, engineId });
}

/**
 * Set where this project keeps its pictures.
 *
 * Refused by the backend when it points outside the project, rather than being
 * quietly rewritten — a directory field is not the place to discover that
 * `../../..` was accepted.
 */
export function setProjectImages(root: string, images: string): Promise<void> {
  return invoke<void>("set_project_images", { root, images });
}

/**
 * Tell the backend the UI has mounted, and get milliseconds since process start.
 *
 * "The window appeared" is not "the application is usable", and only the second
 * is what ADR-0015 budgets — measured from outside the process, window creation
 * reports ~90 ms while nothing is yet on screen.
 */
export function reportReady(): Promise<number> {
  return invoke<number>("report_ready");
}

/** Where a line of the source was set in the PDF, in PDF points from the top left. */
export interface PdfSpot {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Forward search: from a line of a project file to its place in the PDF. */
export async function locateInPdf(
  root: string,
  synctexPath: string,
  path: string,
  line: number,
): Promise<PdfSpot | null> {
  return invoke<PdfSpot | null>("locate_in_pdf", {
    root,
    synctexPath,
    path,
    line,
  });
}

/** Read a produced artefact as bytes — used to hand the PDF to pdf.js. */
/** Where in the source a point in the PDF came from. */
export interface SourceLocation {
  /** Project-relative when `inProject`, absolute otherwise. */
  path: string;
  inProject: boolean;
  /** One-based. */
  line: number;
}

/**
 * Inverse search: which source line produced a point in the PDF.
 *
 * `x` and `y` are PDF points from the top left of the page. Resolves to `null`
 * when the database has nothing to say, which is what a click on a blank part
 * of a page is.
 */
export async function locateInSource(
  root: string,
  synctexPath: string,
  page: number,
  x: number,
  y: number,
): Promise<SourceLocation | null> {
  return invoke<SourceLocation | null>("locate_in_source", {
    root,
    synctexPath,
    page,
    x,
    y,
  });
}

/**
 * Read a project-relative file as bytes.
 *
 * For the things that are not text — a PDF the author wants to look at. Scoped
 * to the project in the Rust process, which is where the boundary is
 * (ADR-0006): composing a path here and handing it to an unscoped reader would
 * put the check in the webview, where it is not a check.
 */
export async function readProjectBytes(
  root: string,
  relativePath: string,
): Promise<Uint8Array> {
  return asBytes(
    await invoke<Bytes>("read_project_bytes", {
      root,
      relativePath,
    }),
  );
}

/**
 * What a command that answers with bytes hands back: an `ArrayBuffer` from
 * the desktop's IPC, a `Uint8Array` from the web build's `fetch`. An array of
 * numbers is what both used to be, and still reads.
 */
type Bytes = ArrayBuffer | Uint8Array | number[];

function asBytes(bytes: Bytes): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

/** A path for a header: every header value must be plain ASCII. */
function headerValue(text: string): string {
  return encodeURIComponent(text);
}

/** Write a project-relative file as bytes, creating its folders. */
export async function writeProjectBytes(
  root: string,
  relativePath: string,
  contents: Uint8Array,
): Promise<void> {
  // The bytes are the body and the paths ride in headers: a raw request,
  // which both hosts carry as bytes rather than as a JSON array of numbers.
  return invoke("write_project_bytes", contents, {
    headers: {
      "yaz-root": headerValue(root),
      "yaz-path": headerValue(relativePath),
    },
  });
}

/** The most one file brought into the project may hold (as Rust refuses). */
export const UPLOAD_LIMIT = 50 * 1024 * 1024;

export async function readArtefact(path: string): Promise<Uint8Array> {
  return asBytes(await invoke<Bytes>("read_artefact", { path }));
}

/** The project as one zip, without `build/` and dot-folders. */
export async function projectArchive(root: string): Promise<Uint8Array> {
  return asBytes(await invoke<Bytes>("project_archive", { root }));
}

/**
 * Ask, in the desktop's own save dialog, where to keep some bytes, and write
 * them there. Where they went, or null when the dialog was cancelled. The web
 * build never calls this: a browser saves a download itself.
 */
export function saveBytesAs(
  name: string,
  contents: Uint8Array,
): Promise<string | null> {
  return invoke("save_bytes_as", contents, {
    headers: { "yaz-name": headerValue(name) },
  });
}

// ---------------------------------------------------------------------------
// The brokered plugin surface.
//
// Every one of these takes a `pluginId` and is refused by the capability broker
// in the Rust process before it does any work (ADR-0006). They are the only way
// a plugin reaches Zotero — there is no unbrokered path, which is what makes the
// Zotero bridge a genuine test of the plugin API rather than a privileged
// insider (ADR-0005).
// ---------------------------------------------------------------------------

/** Which Zotero source is answering, and whether it is current. */
export interface ZoteroStatus {
  source: "better-bibtex" | "local-api" | "exported-bib" | "sqlite" | "web" | "none";
  sourceKey: string;
  isLive: boolean;
  keysAreAuthoritative: boolean;
  dataDir: string | null;
  detail: string | null;
  /**
   * What probing the live source found, whatever the outcome.
   *
   * Separate from `source` because "Zotero is running but its local API is
   * switched off" is fixable in half a minute, and invisible if the user is
   * only told the library is being read offline.
   */
  liveStatusKey: string;
  /** Whether a live source was tried and then demoted after failing. */
  wasDemoted: boolean;
  /**
   * Whether Zotero is running and answering.
   *
   * Separate from `isLive`: queries read a copy of the database, because that
   * is far faster and covers group libraries too. So the source is offline
   * while the data is current, and this is what says so.
   */
  zoteroRunning: boolean;
  /** Libraries the live API reported — personal plus groups. */
  libraryCount: number;
}

/** A library item. */
export interface ZoteroItem {
  key: string;
  citationKey: string | null;
  itemType: string;
  title: string;
  creators: string[];
  year: number | null;
  container: string | null;
}

/** A passage a reader marked in an attachment. */
export interface ZoteroAnnotation {
  key: string;
  itemKey: string;
  kind: "highlight" | "note" | "image" | "ink" | "underline" | "other";
  kindKey: string;
  text: string;
  comment: string | null;
  color: string | null;
  /** Null when the attachment has no pagination. */
  pageLabel: string | null;
  isQuotable: boolean;
}

/** The outcome of ensuring an item is citable from this project. */
export interface CitationKey {
  key: string;
  added: boolean;
  bibliography: string;
  isAuthoritative: boolean;
}

/** Which source is serving library queries. */
export function zoteroStatus(pluginId: string): Promise<ZoteroStatus> {
  return invoke<ZoteroStatus>("plugin_zotero_status", { pluginId });
}

/** Search the library. An empty query lists recent items. */
export function zoteroSearch(
  pluginId: string,
  query: string,
  limit = 50,
): Promise<ZoteroItem[]> {
  return invoke<ZoteroItem[]>("plugin_zotero_search", {
    pluginId,
    query,
    limit,
  });
}

/** Every passage a reader marked in an item. */
export function zoteroAnnotations(
  pluginId: string,
  itemKey: string,
): Promise<ZoteroAnnotation[]> {
  return invoke<ZoteroAnnotation[]>("plugin_zotero_annotations", {
    pluginId,
    itemKey,
  });
}

/** Ensure an item is in the project bibliography and return its citation key. */
export function zoteroEnsureInBibliography(
  pluginId: string,
  root: string,
  itemKey: string,
  bibliography?: string,
  scheme?: string,
  fields?: unknown,
): Promise<CitationKey> {
  return invoke<CitationKey>("plugin_zotero_ensure_in_bibliography", {
    pluginId,
    root,
    itemKey,
    bibliography,
    scheme,
    fields,
  });
}

/** Re-probe the Zotero sources, e.g. after the user starts Zotero. */
export function zoteroReconnect(pluginId: string): Promise<void> {
  return invoke<void>("plugin_zotero_reconnect", { pluginId });
}

/** What refreshing the bibliography from Zotero changed. */
export interface BibliographyRefresh {
  updated: number;
  missing: string[];
  bibliography: string;
}

/** Rewrite every Zotero entry in the project bibliography from the library. */
export function zoteroRefreshBibliography(
  pluginId: string,
  root: string,
  bibliography?: string,
  fields?: unknown,
): Promise<BibliographyRefresh> {
  return invoke<BibliographyRefresh>("plugin_zotero_refresh_bibliography", {
    pluginId,
    root,
    bibliography,
    fields,
  });
}

/** What a plugin has stored about the open project. */
export function pluginGetProjectSettings(
  pluginId: string,
  root: string,
): Promise<unknown> {
  return invoke<unknown>("plugin_get_project_settings", { pluginId, root });
}

/** Store what a plugin wants to remember about the open project. */
export function pluginSetProjectSettings(
  pluginId: string,
  root: string,
  value: unknown,
): Promise<void> {
  return invoke<void>("plugin_set_project_settings", { pluginId, root, value });
}

/** Whether a plugin has a sign-in stored — never what it is. */
export function pluginHasCredential(pluginId: string): Promise<boolean> {
  return invoke<boolean>("plugin_has_credential", { pluginId });
}

/** Store a plugin's sign-in, or forget it when given nothing. */
export function pluginSetCredential(
  pluginId: string,
  secret: string | null,
): Promise<void> {
  return invoke<void>("plugin_set_credential", { pluginId, secret });
}

/**
 * Make a request on a plugin's behalf, spending its stored credential.
 *
 * The secret stays in the Rust process: a plugin says which request to make and
 * never sees the token (ADR-0026).
 */
export function pluginFetchWithCredential(
  pluginId: string,
  url: string,
  method?: string,
  body?: unknown,
): Promise<unknown> {
  return invoke<unknown>("plugin_fetch_with_credential", {
    pluginId,
    url,
    method,
    body,
  });
}

/** What a plugin has stored, or null on first run. */
export function pluginGetSettings(pluginId: string): Promise<unknown> {
  return invoke<unknown>("plugin_get_settings", { pluginId });
}

/** Store what a plugin wants to remember. */
export function pluginSetSettings(
  pluginId: string,
  value: unknown,
): Promise<void> {
  return invoke<void>("plugin_set_settings", { pluginId, value });
}

/** Whether Zotero is installed, wherever its installer puts it. */
export function zoteroInstalled(pluginId: string): Promise<boolean> {
  return invoke<boolean>("plugin_zotero_installed", { pluginId });
}

/** Start Zotero. Which program that is, is the Rust side's to decide. */
export function zoteroLaunch(pluginId: string): Promise<void> {
  return invoke<void>("plugin_zotero_launch", { pluginId });
}

/**
 * What a reveal answered: whether the library had it, and — from the web
 * server, where the server's own opener would show it to nobody — the link for
 * this page to open.
 */
interface Revealed {
  found: boolean;
  open: string | null;
}

function revealed(answer: Revealed | boolean): boolean {
  // A desktop build of an older host answered a plain boolean.
  if (typeof answer === "boolean") return answer;
  if (answer.open) openRevealed(answer.open);
  return answer.found;
}

/** Where a source opens from the browser: the project's reader, zotero.org, or Zotero on this machine. */
export type ZoteroTarget = "reader" | "web" | "app";

const ZOTERO_TARGET_KEY = "yaz.zotero.target";

/** The person's choice, kept in this browser. */
export function zoteroTarget(): ZoteroTarget {
  try {
    const stored = localStorage.getItem(ZOTERO_TARGET_KEY);
    if (stored === "web" || stored === "app") return stored;
  } catch {
    // No storage: the default.
  }
  return "reader";
}

export function setZoteroTarget(target: ZoteroTarget): void {
  try {
    localStorage.setItem(ZOTERO_TARGET_KEY, target);
  } catch {
    // Not kept; it still holds for nothing, which is the default.
  }
}

/**
 * Select the item behind a citation key in Zotero. `false` when the library
 * has no item with that key. The link is the Rust side's to build.
 */
export async function zoteroReveal(
  pluginId: string,
  citationKey: string,
): Promise<boolean> {
  return revealed(
    await invoke<Revealed>("plugin_zotero_reveal", {
      pluginId,
      citationKey,
      target: zoteroTarget(),
    }),
  );
}

export async function zoteroRevealAnnotation(
  pluginId: string,
  annotationKeys: string[],
  citationKey: string | null,
  root: string | null = null,
): Promise<boolean> {
  return revealed(
    await invoke<Revealed>("plugin_zotero_reveal_annotation", {
      pluginId,
      annotationKeys,
      citationKey,
      root,
      target: zoteroTarget(),
    }),
  );
}

/** One highlight by key: `plugin_zotero_highlight`. */
export interface ZoteroHighlight {
  key: string;
  attachmentKey: string;
  page: number | null;
  citationKey: string | null;
  text: string | null;
  comment: string | null;
  color: string | null;
}

export function zoteroHighlight(
  pluginId: string,
  annotationKey: string,
): Promise<ZoteroHighlight | null> {
  return invoke<ZoteroHighlight | null>("plugin_zotero_highlight", {
    pluginId,
    annotationKey,
  });
}

/** A bundled core plugin, as the Rust side reports it. */
export interface CorePlugin {
  id: string;
  name: string;
  description: string;
  /**
   * A single character standing for it, from its manifest.
   *
   * `null` where the manifest gave none, in which case the interface draws a
   * generic mark rather than a gap.
   */
  icon: string | null;
  /** Capability identifiers its manifest declares. */
  capabilities: string[];
  /**
   * Tool names its manifest declares under `provides.tools`.
   *
   * Sent so the runtime can refuse a registration the manifest never mentioned
   * at the call site, where a plugin author will see it. Rust refuses it again
   * on the way to the server; this is the friendly copy, not the enforcing one
   * (ADR-0022).
   */
  tools: string[];
  /** Where its updates come from, or `null` if it does not take any. */
  updates: PluginUpdates | null;
  /** What it says it is, so an update can be compared against it. */
  version: string;
}

/** A plugin's update arrangements, as its manifest declares them. */
export interface PluginUpdates {
  /** `github`, or another source somebody has written. */
  source: string;
  /** `owner/name` for GitHub. */
  repository: string;
  /** `stable` or `prerelease`. */
  channel: string;
}

/** One tool, on its way to the MCP server. */
export interface OutgoingTool {
  pluginId: string;
  name: string;
  /** Already resolved against the active locale. */
  description: string;
  schema: Record<string, unknown> | null;
}

/** The MCP server's state, as Rust reports it. */
export interface McpStatus {
  running: boolean;
  /** `127.0.0.1:PORT`, once it is listening. */
  address: string | null;
  /** What a client must send. Shown so it can be pasted into a config. */
  token: string | null;
  /** How many tools an agent can reach right now. */
  tools: number;
  /** Whether the author has allowed tools that change the paper (ADR-0038). */
  writeAllowed: boolean;
  /** Whether an agent's channel is listening for notes (ADR-0042). */
  listening?: boolean;
}

/** How notes reach the agent (ADR-0042). */
export type Delivery = "direct" | "collected";

/** Where a note for the agent is in its life. */
export type NoteStatus = "waiting" | "sent" | "answered" | "done";

/** A note for the agent, kept beside the paper. */
export interface AgentNote {
  id: string;
  file: string | null;
  quote: string;
  prefix: string;
  suffix: string;
  line: number | null;
  text: string;
  author: string | null;
  created: number;
  status: NoteStatus;
  answer: string | null;
}

/** A project's notes for the agent. */
export interface AgentNotes {
  delivery: Delivery;
  notes: AgentNote[];
}

/** What the author writes into a note. */
export interface NewAgentNote {
  file: string | null;
  quote: string;
  prefix: string;
  suffix: string;
  line: number | null;
  text: string;
  author: string | null;
}

export function agentNotes(root: string): Promise<AgentNotes> {
  return invoke<AgentNotes>("agent_notes", { root });
}

export function agentNoteAdd(
  root: string,
  note: NewAgentNote,
): Promise<AgentNotes> {
  return invoke<AgentNotes>("agent_note_add", { root, note });
}

export function agentNotesSend(root: string): Promise<AgentNotes> {
  return invoke<AgentNotes>("agent_notes_send", { root });
}

export function agentNotesDelivery(
  root: string,
  delivery: Delivery,
): Promise<AgentNotes> {
  return invoke<AgentNotes>("agent_notes_delivery", { root, delivery });
}

export function agentNoteSet(
  root: string,
  id: string,
  change: { status?: NoteStatus; text?: string },
): Promise<AgentNotes> {
  return invoke<AgentNotes>("agent_note_set", {
    root,
    id,
    status: change.status ?? null,
    text: change.text ?? null,
  });
}

export function agentNoteRemove(root: string, id: string): Promise<AgentNotes> {
  return invoke<AgentNotes>("agent_note_remove", { root, id });
}

/** Allow or forbid an agent to call tools that change the paper. */
export function mcpSetWriteAllowed(allowed: boolean): Promise<McpStatus> {
  return invoke<McpStatus>("mcp_set_write_allowed", { allowed });
}

/** Write the open project's `.mcp.json`; resolves to its path. */
export function mcpWriteClientConfig(): Promise<string> {
  return invoke<string>("mcp_write_client_config");
}

/** Remove yaz from the open project's `.mcp.json` again. */
export function mcpForgetClientConfig(): Promise<void> {
  return invoke<void>("mcp_forget_client_config");
}

/** Start answering MCP, on a port or on whichever one is free. */
export function mcpStart(port?: number): Promise<McpStatus> {
  return invoke<McpStatus>("mcp_start", { port: port ?? null });
}

/** Stop answering. */
export function mcpStop(): Promise<McpStatus> {
  return invoke<McpStatus>("mcp_stop");
}

/** Whether it is answering, and where. */
export function mcpStatus(): Promise<McpStatus> {
  return invoke<McpStatus>("mcp_status");
}

/**
 * Replace the tools a plugin provides.
 *
 * Rust checks each against the plugin's manifest and drops what it did not
 * declare, so this is a request rather than an instruction.
 */
export function mcpSetPluginTools(
  pluginId: string,
  tools: OutgoingTool[],
): Promise<McpStatus> {
  return invoke<McpStatus>("mcp_set_plugin_tools", { pluginId, tools });
}

/** Answer a call that came in over `mcp://invoke`. */
export function mcpToolResult(
  id: string,
  result: unknown,
  error: string | null,
): Promise<void> {
  return invoke<void>("mcp_tool_result", { id, result, error });
}

/**
 * The newest version a plugin's own repository offers.
 *
 * `null` covers "takes no updates", "no releases" and "only drafts" — three
 * situations a person reads the same way.
 */
export function pluginLatestRelease(pluginId: string): Promise<string | null> {
  return invoke<string | null>("plugin_latest_release", { pluginId });
}

/** The directory a plugin is being developed in, if one is set. */
export function getDevelopmentPlugin(): Promise<string | null> {
  return invoke<string | null>("get_development_plugin");
}

/**
 * Point yaz at a directory a plugin is being written in, or stop.
 *
 * Rust reads and parses the manifest before storing the path, so a directory
 * that is not a plugin is refused while the person is still looking at the
 * dialog.
 */
export function setDevelopmentPlugin(
  path: string | null,
): Promise<string | null> {
  return invoke<string | null>("set_development_plugin", { path });
}

/** Tell an agent which project it is looking at. */
export function mcpSetProject(root: string | null): Promise<void> {
  return invoke<void>("mcp_set_project", { root });
}

/** Withdraw a plugin's tools, because it was switched off or reloaded. */
export function mcpDropPluginTools(pluginId: string): Promise<McpStatus> {
  return invoke<McpStatus>("mcp_drop_plugin_tools", { pluginId });
}

/**
 * Load the bundled core plugins and report what was granted.
 *
 * Note what is missing: there is no way to *request* a capability from here.
 * The Rust side reads each plugin's manifest and grants from that, because a
 * capability list supplied by the webview would make the broker decorative.
 */
export function pluginList(): Promise<CorePlugin[]> {
  return invoke<CorePlugin[]>("plugin_list");
}

/**
 * Rescope plugin filesystem capabilities to the open project.
 *
 * `previous` is the project this window had open, which is the only one given
 * up: another window on the same server may have a different one open.
 */
export function pluginSetProject(
  root: string | null,
  previous: string | null,
): Promise<void> {
  return invoke<void>("plugin_set_project", { root, previous });
}

/**
 * Point the Zotero bridge at a specific data directory, or `null` to rediscover.
 *
 * Needed because a machine can hold several Zotero profiles pointing at
 * different libraries, and picking the wrong one does not fail — it succeeds
 * against an empty database and looks like "Zotero isn't set up".
 */
export function zoteroSetDataDir(
  pluginId: string,
  path: string | null,
): Promise<ZoteroStatus> {
  return invoke<ZoteroStatus>("plugin_set_zotero_data_dir", { pluginId, path });
}

/** Persist the pane arrangement for a project. */
export function setProjectWorkspace(
  root: string,
  workspace: string,
): Promise<void> {
  return invoke<void>("set_project_workspace", { root, workspace });
}

/** A project opened before. */
export interface RecentProject {
  /** Folder name, which is what a menu shows. */
  name: string;
  /** Full path, used to reopen and as the tooltip. */
  root: string;
}

/**
 * Projects opened before, most recent first.
 *
 * Folders that have since gone are filtered out by the backend: a menu entry
 * that always fails is worse than one that is not there.
 */
export function recentProjects(): Promise<RecentProject[]> {
  return invoke<RecentProject[]>("recent_projects");
}

// ---------------------------------------------------------------------------
// Version control.
//
// Switching it off is a settings line, never a deletion: there is deliberately
// no command that removes a repository. See crates/yaz-app/src/vcs_commands.rs.
// ---------------------------------------------------------------------------

/** One recorded version. */
export interface Commit {
  id: string;
  shortId: string;
  summary: string;
  author: string;
  /** ISO-8601, formatted by the backend. */
  timestamp: string;
}

/** A file that differs from the last version. */
export interface FileChange {
  /** Relative to the project. */
  path: string;
  kind: "added" | "modified" | "deleted" | "other";
}

/** Whom a version is recorded in the name of. */
export interface VersionAuthor {
  name: string;
  email: string;
}

/** A version-control backend the user could choose. */
export interface VcsBackend {
  id: string;
  labelKey: string;
  available: boolean;
}

/** Whether a project is being recorded, and the state of its history. */
export interface VcsStatus {
  /** Whether yaz is recording versions for this project. */
  enabled: boolean;
  backend: string;
  /** Whether that backend works on this machine. */
  available: boolean;
  /** Whether the project has a history at all. */
  initialised: boolean;
  /** Whether anything differs from the last recorded version. */
  dirty: boolean;
  head: Commit | null;
  /** The branch the project is on. */
  branch: string | null;
  /** Who records versions instead of yaz (`commits` in `yaz.toml`). */
  keeper: string | null;
}

/** Every backend, whether or not it works here. */
export function vcsBackends(): Promise<VcsBackend[]> {
  return invoke<VcsBackend[]>("vcs_backends");
}

/** Whether a project is being recorded. */
export function vcsStatus(root: string): Promise<VcsStatus> {
  return invoke<VcsStatus>("vcs_status", { root });
}

/** Start recording versions, creating the repository if there is none. */
export function vcsEnable(root: string, backend: string): Promise<VcsStatus> {
  return invoke<VcsStatus>("vcs_enable", { root, backend });
}

/** Stop recording. Leaves the repository and every version untouched. */
export function vcsDisable(root: string): Promise<VcsStatus> {
  return invoke<VcsStatus>("vcs_disable", { root });
}

/**
 * Record a version.
 *
 * Omit `message` to have one generated from what changed. A message the author
 * wrote always wins; the backend never overrules it.
 */
export function vcsCommit(
  root: string,
  message?: string,
  paths?: string[],
  author?: VersionAuthor | null,
): Promise<Commit | null> {
  return invoke<Commit | null>("vcs_commit", {
    root,
    message: message ?? null,
    paths: paths ?? null,
    author: author ?? null,
  });
}

/** The versions that changed one file, most recent first. */
export function vcsHistoryOf(root: string, path: string): Promise<Commit[]> {
  return invoke<Commit[]>("vcs_history_of", { root, path });
}

/** The files a version changed against the one before it. */
export function vcsFilesChanged(root: string, commit: string): Promise<FileChange[]> {
  return invoke<FileChange[]>("vcs_files_changed", { root, commit });
}

/** One file's text as a version recorded it, or `null` when it has none. */
export function vcsFileAt(
  root: string,
  commit: string,
  path: string,
): Promise<string | null> {
  return invoke<string | null>("vcs_file_at", { root, commit, path });
}

/** Put one file back to how a version recorded it. */
export function vcsRestoreFile(root: string, commit: string, path: string): Promise<void> {
  return invoke<void>("vcs_restore_file", { root, commit, path });
}

/** The files that differ from the last version. */
export function vcsChanges(root: string): Promise<FileChange[]> {
  return invoke<FileChange[]>("vcs_changes", { root });
}

/** How one file differs from the last version, as a unified diff. */
export function vcsDiff(root: string, path: string): Promise<string> {
  return invoke<string>("vcs_diff", { root, path });
}

/** Recorded versions, most recent first. */
export function vcsHistory(root: string): Promise<Commit[]> {
  return invoke<Commit[]>("vcs_history", { root });
}

/** Put the project back to a recorded version. */
export function vcsRestore(root: string, commit: string): Promise<void> {
  return invoke<void>("vcs_restore", { root, commit });
}

// ---------------------------------------------------------------------------
// Appearance: themes, colour mode, interface language.

/** A theme that can be chosen. */
export interface ThemeInfo {
  id: string;
  /** The author's own name for it, so it is data rather than a message key. */
  name: string;
  author: string;
  version: string;
  description: string;
  /** Whether it ships with the application. */
  bundled: boolean;
}

/** What the interface looks like and speaks. */
export interface Appearance {
  theme: string;
  colourMode: "system" | "light" | "dark";
  interfaceLocale: string;
}

export async function getAppearance(): Promise<Appearance> {
  return invoke<Appearance>("get_appearance");
}

export async function setAppearance(appearance: Appearance): Promise<void> {
  return invoke("set_appearance", { appearance });
}

export async function listThemes(): Promise<ThemeInfo[]> {
  return invoke<ThemeInfo[]>("list_themes");
}

/** The stylesheet of an installed theme; empty for the bundled one. */
export async function themeStylesheet(id: string): Promise<string> {
  return invoke<string>("theme_stylesheet", { id });
}

/** Write a theme bundle into a folder. Resolves to where it was written. */
export async function exportTheme(
  directory: string,
  manifest: string,
  css: string,
): Promise<string> {
  return invoke<string>("export_theme", { directory, manifest, css });
}

/** Write a theme bundle into the themes folder, ready to be chosen. */
export async function saveTheme(
  manifest: string,
  css: string,
): Promise<ThemeInfo> {
  return invoke<ThemeInfo>("save_theme", { manifest, css });
}

/** Copy a theme bundle into the themes folder. */
export async function installTheme(source: string): Promise<ThemeInfo> {
  return invoke<ThemeInfo>("install_theme", { source });
}

// ---------------------------------------------------------------------------
// The keyboard.

/** What the user changed about the shortcuts. */
export interface KeyPreferencesDto {
  disabledSuites: string[];
  overrides: Record<string, string>;
}

/** Which optional text formats have their own support switched off. */
export interface FormatPreferencesDto {
  disabled: string[];
}

export async function getFormatPreferences(): Promise<FormatPreferencesDto> {
  return invoke<FormatPreferencesDto>("get_format_preferences");
}

export async function setFormatPreferences(
  preferences: FormatPreferencesDto,
): Promise<void> {
  return invoke("set_format_preferences", { preferences });
}

export async function getKeyPreferences(): Promise<KeyPreferencesDto> {
  return invoke<KeyPreferencesDto>("get_key_preferences");
}

export async function setKeyPreferences(
  preferences: KeyPreferencesDto,
): Promise<void> {
  return invoke("set_key_preferences", { preferences });
}

/**
 * The switches under View, as they were left.
 *
 * Per install rather than per project: whether somebody reads with the comments
 * on is a fact about them, not about the paper.
 */
export interface ViewPreferences {
  richText: boolean;
  documentView: string;
  lineNumbering: string;
  wrap: boolean;
  comments: boolean;
  lineBreaks: boolean;
  machinery: boolean;
  tablesLocked: boolean;
  paperLight: boolean;
  zoom: number;
  /**
   * Vim keys, and the switches below it.
   *
   * Not views, and kept here anyway: the question they answer is the same one —
   * how yaz is set up for this person — and a second file for it would be a
   * second place to look before anybody could say whether a preference
   * survives a restart.
   */
  vimMode: boolean;
  autosave: boolean;
  dimBuild: boolean;
  showHidden: boolean;
  showOther: boolean;
  showBuild: boolean;
  /** Whether what `.gitignore` or `hide` leave out appears in the file list. */
  showIgnored: boolean;
  ribbonOpen: boolean;
  ribbonHeight: string;
  ribbonVertical: boolean;
}

export function getViewPreferences(): Promise<ViewPreferences> {
  return invoke<ViewPreferences>("get_view_preferences");
}

export function setViewPreferences(view: ViewPreferences): Promise<void> {
  return invoke("set_view_preferences", { view });
}

/**
 * Create a folder inside the project.
 *
 * Parents come with it, so `chapters/appendix` is one call. Every path here is
 * resolved against the project root by the Rust side, which is where "may this
 * be touched" is decided (ADR-0006) — the webview composes a name, never a
 * permission.
 */
export function createDirectory(
  root: string,
  relativePath: string,
): Promise<void> {
  return invoke("create_directory", { root, relativePath });
}

/** Create an empty file inside the project. */
export function createFile(root: string, relativePath: string): Promise<void> {
  return invoke("create_file", { root, relativePath });
}

/**
 * Rename a file or folder where it is.
 *
 * `name` is the new final component, not a path: a rename that took a path
 * would be a move, and one nobody asked for.
 */
export function renameEntry(
  root: string,
  relativePath: string,
  name: string,
): Promise<void> {
  return invoke("rename_entry", { root, relativePath, name });
}

/**
 * Send a file or folder to the recycle bin.
 *
 * The bin rather than an unlink, and that is the point: a delete on a
 * right-click menu is eventually a delete on the wrong row.
 */
export function deleteEntry(root: string, relativePath: string): Promise<void> {
  return invoke("delete_entry", { root, relativePath });
}

/**
 * Create a project folder with a document in it, and open it.
 *
 * Returns the project as {@link openProject} would, so the shell has the file
 * list and the entry document without a second call.
 */
export function createProject(
  parent: string,
  name: string,
  kind: string,
  numbered = false,
): Promise<ProjectInfo> {
  return invoke<ProjectInfo>("create_project", {
    parent,
    name,
    kind,
    layout: numbered ? "numbered" : "plain",
  });
}

/** Whether a project is shared as a session, and why not if it is not. */
export interface CollabStatus {
  shared: boolean;
  /** The message key saying why not. */
  reason: string | null;
  /** The collaboration server link: `none` for a host that is the whole session. */
  upstream: string;
}

export function collabStatus(root: string): Promise<CollabStatus> {
  return invoke<CollabStatus>("collab_status", { root });
}

/** What a flush wrote, and what else happened to the folder. */
export interface FlushReport {
  written: string[];
  folder: FolderReport;
}

/** What happened to the folder behind a session's back. */
export interface FolderReport {
  imported: string[];
  kept: { path: string; copy: string }[];
  removed: string[];
  refused: string[];
}

/**
 * Bring the folder up to date with everything this page has seen: the host
 * waits until its replica holds the state vector, then writes the files.
 */
export function collabFlush(
  root: string,
  stateVector: Uint8Array,
): Promise<FlushReport> {
  return invoke<FlushReport>("collab_flush", {
    root,
    stateVector: Array.from(stateVector),
  });
}

/** Look at the folder now, for files written by something other than yaz. */
export function collabRescan(root: string): Promise<void> {
  return invoke<void>("collab_rescan", { root });
}

/** Append to a plugin's journal (ADR-0039). */
export function pluginJournalAppend(
  pluginId: string,
  entry: Record<string, unknown>,
): Promise<void> {
  return invoke("plugin_journal_append", { pluginId, entry });
}

/** A plugin's last journal entries, oldest first. */
export function pluginJournalRead(
  pluginId: string,
  limit?: number,
): Promise<Record<string, unknown>[]> {
  return invoke("plugin_journal_read", { pluginId, limit: limit ?? null });
}

/** Record a version of named project files, for a plugin with `vcs`. */
export function pluginVcsCommit(
  pluginId: string,
  root: string,
  message: string,
  paths: string[],
  author?: VersionAuthor | null,
): Promise<Commit | null> {
  return invoke("plugin_vcs_commit", {
    pluginId,
    root,
    message,
    paths,
    author: author ?? null,
  });
}
