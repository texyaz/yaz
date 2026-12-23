/**
 * The public plugin API for yaz.
 *
 * # What this is
 *
 * Everything a plugin can do, and nothing else. Plugins run in the application's
 * webview with full DOM access — which is what lets them build real user
 * interfaces — but they have **no ambient authority**: `fetch`,
 * `XMLHttpRequest`, WebSocket and the raw IPC handle are removed before plugin
 * code runs. Privileged operations go through the methods here, and every one of
 * them is brokered by the Rust core against the capabilities the user granted.
 *
 * # Two rules that shape this file
 *
 * **No framework types.** The application shell is built with Svelte, and
 * nothing here exposes that. A plugin receives `HTMLElement`s and plain objects.
 * This is what allows the shell to be rebuilt on a different framework without
 * breaking a single plugin.
 *
 * **This is a promise.** Every export is semver-stable. A breaking change is a
 * major bump, without exception, because plugin authors depend on that being
 * trustworthy.
 *
 * @see {@link https://generalpawz.github.io/yaz/adr/0005-extensibility-tiers | ADR-0005}
 * @see {@link https://generalpawz.github.io/yaz/adr/0006-plugin-runtime-and-capabilities | ADR-0006}
 *
 * @packageDocumentation
 */

/**
 * Base class for a plugin. Every plugin's entry point default-exports a subclass.
 *
 * @example
 * ```ts
 * import { Plugin } from "@yaz/api";
 *
 * export default class WordGoal extends Plugin {
 *   async onload() {
 *     this.addCommand({
 *       id: "show-goal",
 *       nameKey: "word-goal.command.show",
 *       callback: () => this.app.notices.show("word-goal.notice.on-track"),
 *     });
 *   }
 * }
 * ```
 *
 * @since 0.1.0
 */
export abstract class Plugin {
  /** The application this plugin is loaded into. */
  readonly app!: App;

  /** Called once when the plugin is enabled. Keep it fast — it is on the startup path. */
  abstract onload(): void | Promise<void>;

  /**
   * Called when the plugin is disabled or the application is closing.
   *
   * Anything registered through `add*` or `register*` is cleaned up
   * automatically; this is for resources the API does not know about.
   */
  onunload(): void | Promise<void> {}

  /**
   * Offer a task list to the Tasks tab.
   *
   * The tab, and what a task *is*, are core; where the tasks come from is not
   * ({@link https://generalpawz.github.io/yaz/adr/0026-task-providers-and-credentials | ADR-0026}).
   * Todoist fills it today and a Things or Microsoft To Do plugin fills the
   * same one tomorrow, with no change to the tab.
   *
   * @since 0.3.0
   */
  registerTaskProvider(_provider: TaskProvider): void {
    throw new Error("not implemented");
  }

  /** Register a command, available in the palette and bindable to a key. */
  addCommand(_command: Command): void {
    throw new Error("not implemented");
  }

  /**
   * Add a settings panel for this plugin.
   *
   * Rendered inside the application's own Settings, under Plugins, so a user
   * looks in one place for every setting rather than hunting for each plugin's
   * idea of where its own belong.
   */
  addSettingsTab(_tab: SettingsTab): void {
    throw new Error("not implemented");
  }

  /** Add an editor extension — a completion source, decoration, or diagnostic. */
  registerEditorExtension(_extension: EditorExtension): void {
    throw new Error("not implemented");
  }

  /**
   * Turn something dropped on the editor into text.
   *
   * Registering does not take the drop away from anyone: every handler is
   * offered it in turn and the first that returns text wins, so a plugin that
   * does not recognise what was dropped simply returns `null` and the editor
   * falls back to inserting the plain text itself. A drop therefore always does
   * something, whatever is or is not installed.
   *
   * @since 0.3.0
   */
  registerDropHandler(_handler: DropHandler): void {
    throw new Error("not implemented");
  }

  /**
   * Teach the editor a text format.
   *
   * The editor opens any text file with line numbers, wrapping, Vim and
   * search whether or not a plugin knows the format; what this adds is
   * highlighting and whatever else the format wants. So registering is
   * additive and failing to register is not fatal — a format nobody
   * contributes is a file that still opens.
   *
   * @since 0.3.0
   */
  registerFormat(_format: FormatContribution): void {
    throw new Error("not implemented");
  }

  /**
   * Teach the preview what a package's commands mean.
   *
   * yaz knows LaTeX itself — the kernel and the standard classes — and nothing
   * else. `\gls` is glossaries, `\parencite` is biblatex, `\enquote` is
   * csquotes: each is somebody's package, each could be replaced by another
   * doing the same job, and there is no end to the list. So they arrive from
   * here.
   *
   * # This is a declaration, not a scanner
   *
   * A plugin never walks the document. yaz walks it once per keystroke and a
   * second walk costs more than everything else in the pass put together — so
   * a contribution says *what a name means*, and yaz does the finding. A
   * plugin never sees an offset.
   *
   * A contribution may not claim a name LaTeX itself defines. `\section` means
   * what LaTeX says it means, and a preview that depended on which plugins were
   * installed would be a preview of something other than the document.
   *
   * \since 0.3.0
   */
  registerLatexVocabulary(_vocabulary: LatexVocabulary): void {
    throw new Error("not implemented");
  }

  /**
   * Offer a tool to whatever agent is driving yaz over MCP.
   *
   * A tool is a **declaration, not a capability**. It can do nothing the
   * plugin could not already do — it runs the plugin's own code, inside the
   * plugin's own grants — so it is not something the broker has to allow. What
   * it is, is something a future registry must be able to read off a manifest
   * without running anything: *what does this plugin add to yaz?*
   * ([ADR-0022](https://texyaz.github.io/yaz/adr/0022-mcp-and-tool-declaration).)
   *
   * That is why the manifest has to say so first:
   *
   * ```json
   * "provides": { "tools": [
   *   { "name": "search-library", "descriptionKey": "zotero-tool-search" }
   * ] }
   * ```
   *
   * A tool the manifest did not declare is **refused**. Without that the
   * declaration would be a comment, free to drift out of date, and the answer
   * to "what does this plugin add" would be "run it and see".
   *
   * \since 0.3.0
   */
  registerTool(_tool: ToolContribution): void {
    throw new Error("not implemented");
  }

  /**
   * Offer something to do with a cited work, from its right-click menu in the
   * Citations tab.
   *
   * The tab is yaz's, because a `.bib` is a `.bib` whoever filled it; what a
   * reference manager can do with one of its works — show it in the manager —
   * is the manager's plugin's to offer. The action receives the citation key
   * and nothing else.
   *
   * \since 0.4.0
   */
  registerCitationAction(_action: CitationAction): void {
    throw new Error("not implemented");
  }

  /** Read this plugin's persisted settings. */
  loadData<T>(): Promise<T | null> {
    throw new Error("not implemented");
  }

  /** Persist this plugin's settings. */
  saveData<T>(_data: T): Promise<void> {
    throw new Error("not implemented");
  }
}

/**
 * The application surface available to a plugin.
 *
 * @since 0.1.0
 */
export interface App {
  /** The open project, or `null` if none is open. */
  readonly project: ProjectApi | null;
  /** The active editor, or `null` if no document is focused. */
  readonly editor: EditorApi | null;
  /** Panes, tabs and views. */
  readonly workspace: WorkspaceApi;
  /** Filesystem access, bounded by granted capabilities. */
  readonly fs: FileSystemApi;
  /** Message resolution against the active locale. */
  readonly i18n: I18nApi;
  /** Where this plugin keeps what it needs to remember. */
  readonly settings: SettingsApi;
  /** A sign-in this plugin holds, kept by the operating system. */
  readonly credentials: CredentialApi;
  /** Task lists, which a to-do plugin fills and the Tasks tab shows. */
  readonly tasks: TasksApi;
  /** Putting a picture into the project, wherever the project keeps them. */
  readonly images: ImagesApi;
  /** The Details tab: what the thing under the cursor actually is. */
  readonly details: DetailsApi;
  /** Transient user-facing messages. */
  readonly notices: NoticeApi;
  /** Chooser dialogs. */
  readonly ui: UiApi;
  /** Zotero library access. Requires the `zotero` capability. */
  readonly zotero: ZoteroApi;
  /** Obsidian vault access. Requires the `obsidian` capability. */
  readonly obsidian: ObsidianApi;
  /**
   * What this plugin remembers across projects, as a journal it appends to.
   *
   * @since 0.4.0
   */
  readonly journal: JournalApi;
  /**
   * Recording versions in the project's version control. Requires the `vcs`
   * capability.
   *
   * @since 0.4.0
   */
  readonly vcs: VcsApi;
}

/**
 * Something to do with a cited work, offered on its right-click menu in the
 * Citations tab.
 *
 * @since 0.4.0
 */
export interface CitationAction {
  /** Unique within the plugin. */
  id: string;
  /** Message key for the menu entry. */
  labelKey: string;
  /**
   * Whether it can be done right now — "Show in Zotero" while Zotero is not
   * reachable cannot. Shown greyed out when not, rather than missing, so the
   * entry is still discoverable. Asked when the menu opens.
   */
  isAvailable?(citationKey: string): boolean | Promise<boolean>;
  run(citationKey: string): void | Promise<void>;
}

/**
 * A journal a plugin appends to and reads back.
 *
 * Kept with the user's configuration, not with any project, so what it
 * remembers carries from one paper to the next — and stays on this machine:
 * it is never committed and never synced by yaz. Namespaced by plugin, like
 * settings. Each entry is one JSON value of at most 64 KiB.
 *
 * @since 0.4.0
 */
export interface JournalApi {
  /** Add an entry at the end. */
  append(entry: Record<string, unknown>): Promise<void>;
  /** The last `limit` entries (default 200, at most 2000), oldest first. */
  read<T = Record<string, unknown>>(limit?: number): Promise<T[]>;
}

/**
 * Recording versions in the project's own version control.
 *
 * Only files inside the open project, only into a repository the project
 * already has (creating one is the author's decision), and only the files
 * named — other work in progress stays out. Commits are made in the user's
 * name and run the repository's hooks. Requires the `vcs` capability.
 *
 * @since 0.4.0
 */
export interface VcsApi {
  /**
   * Save the open document, then record a version of the files it is made
   * of. Resolves to `null` when nothing in them changed.
   */
  commitDocument(message: string): Promise<VcsCommit | null>;
  /** Record a version of these project-relative files. */
  commit(message: string, paths: string[]): Promise<VcsCommit | null>;
}

/** A recorded version. @since 0.4.0 */
export interface VcsCommit {
  id: string;
  shortId: string;
  summary: string;
}

/**
 * A named command.
 *
 * Note that `nameKey` is a message key, not a label. Hardcoded user-facing
 * strings are rejected by lint — see ADR-0011. The command registry is also what
 * generates the command reference in the docs, so the key must resolve.
 *
 * @since 0.1.0
 */
export interface Command {
  /** Unique within the plugin. */
  id: string;
  /** Message key for the display name. */
  nameKey: string;
  /** Message key for the longer description shown in the docs and palette. */
  descriptionKey?: string;
  /** Default keybinding, e.g. `"Mod+Shift+G"`. `Mod` is Ctrl on Windows/Linux. */
  defaultHotkey?: string;
  /** Invoked when the command runs. */
  callback: () => void | Promise<void>;
  /**
   * Return `false` to hide the command in the current context, e.g. when no
   * document is open.
   */
  isAvailable?: () => boolean;
}

/**
 * The active editor.
 *
 * There is exactly one editor buffer per document and it holds the raw `.tex`
 * source in **both** source and visual mode — visual mode is decorations over
 * this same text, not a separate document model. An extension registered here
 * therefore works in both modes without knowing modes exist.
 *
 * @see {@link https://generalpawz.github.io/yaz/adr/0004-editor-core-codemirror-single-buffer | ADR-0004}
 * @since 0.1.0
 */
export interface EditorApi {
  /** The full buffer contents — always the real LaTeX source. */
  getText(): string;
  /** Replace a byte range. */
  replaceRange(from: number, to: number, text: string): void;
  /** Current selection as byte offsets. */
  getSelection(): { from: number; to: number };
  /**
   * Replace the selection with `text`, or insert at the cursor when nothing is
   * selected.
   *
   * Equivalent to `replaceRange(...getSelection(), text)`, which is what every
   * plugin that inserts anything would otherwise write.
   */
  insertAtCursor(text: string): void;
  /** Which rendering mode is active. Does not affect the buffer contents. */
  getMode(): "source" | "visual";
  /**
   * Select a range and scroll it into view.
   *
   * For navigating to something the plugin found — an outline entry, a search
   * result, a diagnostic. Offsets address the raw source in both modes, because
   * there is only one buffer (ADR-0004).
   */
  revealRange(from: number, to: number): void;
}

/**
 * Filesystem access, bounded by granted capabilities.
 *
 * Every call is brokered by the Rust core. Paths are canonicalised — `..`
 * collapsed and symlinks resolved — *before* being checked against the granted
 * root, so traversal and symlink escapes are refused rather than followed.
 *
 * @since 0.1.0
 */
export interface FileSystemApi {
  /**
   * Read a file as text.
   *
   * @throws {CapabilityError} if the path is outside the granted capabilities.
   */
  readText(path: string): Promise<string>;

  /**
   * Write a file, atomically.
   *
   * @throws {CapabilityError} if the path is outside the granted capabilities.
   */
  writeText(path: string, contents: string): Promise<void>;

  /**
   * Write a file as bytes, creating the folders above it.
   *
   * For what is not text: an image, a generated figure. Same capability check
   * as {@link FileSystemApi.writeText} — the bytes make no difference to
   * *where* a plugin may write.
   *
   * @throws {CapabilityError} if the path is outside the granted capabilities.
   * @since 0.3.0
   */
  writeBytes(path: string, contents: Uint8Array): Promise<void>;

  /** List a directory. */
  list(path: string): Promise<string[]>;
}

/**
 * Thrown when a plugin attempts an operation outside its granted capabilities.
 *
 * The three cases are distinct and worth handling differently: `not-declared`
 * is a bug in the plugin's manifest, `not-granted` means the user declined or
 * revoked, and `out-of-scope` means the capability is held but this particular
 * path or host is not covered by it.
 *
 * @since 0.1.0
 */
export class CapabilityError extends Error {
  constructor(
    /** The capability that would have been required. */
    readonly capability: string,
    /** Why the request was refused. */
    readonly reason: "not-declared" | "not-granted" | "out-of-scope",
  ) {
    super(`capability ${capability} refused: ${reason}`);
    this.name = "CapabilityError";
  }
}

/** Message resolution against the active interface locale. @since 0.1.0 */
export interface I18nApi {
  /** Resolve a message key, with optional interpolation parameters. */
  t(key: string, params?: Record<string, string | number>): string;
  /** The active interface locale, e.g. `"de-AT"`. */
  readonly locale: string;
}

/** Transient user-facing messages. @since 0.1.0 */
export interface NoticeApi {
  /** Show a notice. Takes a message key, never a literal string. */
  show(key: string, params?: Record<string, string | number>): void;
}

/**
 * A sign-in for a service, kept by the operating system.
 *
 * Windows Credential Manager, macOS Keychain, or the Secret Service on Linux —
 * never a file in the configuration directory, which would put a token in every
 * backup and every synced folder.
 *
 * Note what is missing: there is no way to *read* the secret. A plugin says
 * which request to make and yaz spends the credential on its behalf, against
 * the hosts the manifest declared. So a plugin holding a token cannot copy it
 * or send it anywhere else
 * ({@link https://generalpawz.github.io/yaz/adr/0026-task-providers-and-credentials | ADR-0026}).
 *
 * Requires the `credential` capability.
 *
 * @since 0.3.0
 */
export interface CredentialApi {
  /** Whether a sign-in is stored — not what it is. */
  has(): Promise<boolean>;
  /** Store one, replacing whatever was there. */
  set(secret: string): Promise<void>;
  /** Forget it. This does not revoke it with the service. */
  forget(): Promise<void>;
  /**
   * Make a request with the stored credential attached as a bearer token.
   *
   * The host must be one the manifest declared under `net`: holding a
   * credential does not imply permission to reach anywhere with it.
   */
  fetch(
    url: string,
    options?: { method?: "GET" | "POST" | "DELETE"; body?: unknown },
  ): Promise<unknown>;
}

/**
 * The Details tab.
 *
 * One tab, shared. Clicking a citation shows what the bibliography says about
 * it; clicking a glossary term shows its definition; clicking a task shows when
 * it is due and what list it is on. Every one of those comes from somewhere
 * else — core, the packages plugin, a to-do plugin — and a tab each would be
 * three tabs the reader has to keep track of for one question they keep asking:
 * *what is this thing?*
 *
 * So the shape is core and the contents are not. A plugin describes its own
 * things in terms core can draw, and never draws them itself — which is what
 * keeps a citation and a task looking like they belong to the same application.
 *
 * @since 0.3.0
 */
export interface DetailsApi {
  /** Show this, replacing whatever was there. */
  show(detail: Detail): void;
  /** Show nothing, for a selection that has moved off anything. */
  clear(): void;
}

/**
 * One thing, described.
 *
 * Deliberately plain: a heading, some labelled rows, and things you can do
 * about it. Every richer idea — a picture, a nested list, a chart — is a
 * different tab's job, and a details pane that could render anything would
 * quickly render six different-looking things.
 *
 * @since 0.3.0
 */
export interface Detail {
  /**
   * Which plugin or part of yaz this came from.
   *
   * Not shown. It is here so that a later selection from the same source
   * replaces this rather than stacking, and so clearing one source's detail
   * does not clear another's.
   */
  source: string;
  /** Message key naming the kind: "Citation", "Glossary entry", "Task". */
  kindKey: string;
  /** The thing itself. Data, so a string rather than a message key. */
  title: string;
  /** A second line, where there is one worth having. */
  subtitle?: string | undefined;
  /**
   * Longer prose about it — a task's description, a note on a source.
   *
   * Separate from {@link fields} because a paragraph in a labelled row wraps
   * into a column three words wide, and because its own line breaks are the
   * author's and are kept.
   *
   * @since 0.4.0
   */
  body?: string | undefined;
  /** Labelled rows, in the order they should read. */
  fields?: DetailField[] | undefined;
  /**
   * Rename it from here, where renaming makes sense.
   *
   * Absent for a thing whose name is not the user's to change — a citation key
   * belongs to the `.bib`, and a glossary term to the document.
   *
   * @since 0.4.0
   */
  rename?: ((title: string) => void | Promise<void>) | undefined;
  /** Rows that can be typed into. @since 0.4.0 */
  edits?: DetailEdit[] | undefined;
  /** What can be changed about it from here. @since 0.4.0 */
  choices?: DetailChoice[] | undefined;
  /** What can be done about it from here. */
  actions?: DetailAction[] | undefined;
}

/** One labelled row. @since 0.3.0 */
export interface DetailField {
  /** Message key for the label — the label is interface text (ADR-0011). */
  labelKey: string;
  /** The value. Data, so not a key. */
  value: string;
}

/** Something that can be done about the thing shown. @since 0.3.0 */
export interface DetailAction {
  /** Message key for the button. */
  labelKey: string;
  run(): void | Promise<void>;
}

/**
 * A labelled row the reader can type into.
 *
 * Separate from {@link DetailField}, which is what the thing *is* and cannot be
 * changed here, and from {@link DetailChoice}, which offers a fixed set of
 * answers. This one takes whatever is typed.
 *
 * @since 0.4.0
 */
export interface DetailEdit {
  /** Message key for the label — interface text (ADR-0011). */
  labelKey: string;
  /** What is there now. Data, so a string rather than a message key. */
  value: string;
  /**
   * How it is edited.
   *
   * `text` is one line. `paragraph` is several. `date` is **both** a day
   * picker and a text field over the same value, because a service that
   * understands "every Monday" is a service where the picker cannot express
   * what the user means, and one that only takes text is one where choosing
   * next Tuesday means knowing the date.
   */
  kind: "text" | "paragraph" | "date";
  /** Message key for the placeholder, where an empty value needs explaining. */
  placeholderKey?: string | undefined;
  /** Write it back. Called when the field is left, not on every keystroke. */
  save(value: string): void | Promise<void>;
}

/**
 * A labelled dropdown the reader can change.
 *
 * Separate from {@link DetailField} because a field is what the thing *is* and
 * a choice is something about it that can be moved. The tab is otherwise a
 * place to read, so what can be changed from it has to look different from
 * what cannot.
 *
 * @since 0.4.0
 */
export interface DetailChoice {
  /** Message key for the label — interface text (ADR-0011). */
  labelKey: string;
  /** Which option is chosen, by value, or `null` for none of them. */
  value: string | null;
  /** What can be chosen. */
  options: DetailOption[];
  /**
   * Message key for an empty option — a task in no section at all.
   *
   * Omitted where the choice is not optional, in which case no empty option is
   * offered.
   */
  noneKey?: string | undefined;
  /** Make the change. Called with `null` when the empty option is chosen. */
  choose(value: string | null): void | Promise<void>;
}

/** One answer a {@link DetailChoice} offers. @since 0.4.0 */
export interface DetailOption {
  value: string;
  /** What to show. Data, so a string rather than a message key. */
  label: string;
}

/**
 * Putting a picture into the project.
 *
 * A plugin cannot decide where a project keeps its pictures, and should not
 * have to: the directory is a per-project setting a template often dictates,
 * and the naming has to avoid what is already there. So the plugin hands over
 * the bytes and gets back the path the document should refer to.
 *
 * Writing still goes through the capability broker like every other file
 * operation (ADR-0006) — this is a convenience over `fs`, not a way round it.
 *
 * @since 0.4.0
 */
export interface ImagesApi {
  /**
   * Save a picture into the project, and answer where it went.
   *
   * The path is project-relative and uses forward slashes, ready to be written
   * into an `\includegraphics`. `null` when there is no project open or the
   * type is one LaTeX cannot include — in which case yaz has already said so,
   * and the caller should insert nothing rather than a reference to a file that
   * is not there.
   */
  save(bytes: Uint8Array, type: string): Promise<string | null>;
}

/** Task lists. @since 0.3.0 */
export interface TasksApi {
  /** What the Tasks tab is showing, so a provider can ask it to refresh. */
  refresh(): void;
}

/**
 * A list of things to do, from wherever the author keeps them.
 *
 * Every method answers about the provider's own service. None of them knows
 * about the tab, and the tab knows about none of them — which is the property
 * that makes a second to-do integration a new plugin and no change here.
 *
 * @since 0.3.0
 */
export interface TaskProvider {
  /** Stable identifier, e.g. `todoist`. Recorded against the project. */
  id: string;
  /** Message key naming the service, for the tab and the settings. */
  nameKey: string;
  /** Whether the plugin can talk to the service — signed in and reachable. */
  isReady(): Promise<boolean>;
  /**
   * Which of the service's projects the open yaz project is linked to.
   *
   * The provider owns the storage — it is a per-project setting of its own
   * ({@link SettingsApi.forProject}) — and the tab only asks. So a provider is
   * free to remember more than an id, and the tab is free to know nothing
   * about what.
   */
  linkedProject(): Promise<TaskProject | null>;
  /** Link the open yaz project to one, or to none. */
  link(project: TaskProject | null): Promise<void>;
  /** The projects a task list could be linked to. */
  listProjects(): Promise<TaskProject[]>;
  /** Make a new one, for a paper that does not have one yet. */
  createProject(name: string): Promise<TaskProject>;
  /** What is on the list. */
  listTasks(projectId: string): Promise<Task[]>;
  /** Add to it. */
  createTask(projectId: string, title: string): Promise<Task>;
  /** Tick one off. */
  completeTask(taskId: string): Promise<void>;
  /**
   * The sections this project is divided into.
   *
   * Optional: a service without sections does not implement it, and nothing
   * offers to move a task between them.
   *
   * @since 0.4.0
   */
  listSections?(projectId: string): Promise<TaskSection[]>;
  /**
   * Move a task into a section, or out of every one.
   *
   * @since 0.4.0
   */
  moveTask?(taskId: string, sectionId: string | null): Promise<void>;
  /**
   * Change a task.
   *
   * Only the fields present in the patch are touched, so a caller changing a
   * due date does not have to know what the description currently says — and
   * cannot blank it by not sending it.
   *
   * @since 0.4.0
   */
  updateTask?(taskId: string, patch: TaskPatch): Promise<void>;
}

/**
 * What to change about a task.
 *
 * Every field optional and absent-means-leave-alone. `null` is a real value
 * where the field can be cleared — a task with no due date.
 *
 * @since 0.4.0
 */
export interface TaskPatch {
  title?: string;
  notes?: string;
  /**
   * When it is due, as the user typed it.
   *
   * Passed through rather than parsed here: a service that understands "every
   * Monday" should get the chance, and a date this turned into an ISO string
   * first would lose the recurrence.
   */
  due?: string | null;
  /** On the contract's scale, where 1 is the most urgent. */
  priority?: number | null;
}

/** A project in the to-do service, which a paper can be linked to. @since 0.3.0 */
export interface TaskProject {
  id: string;
  name: string;
}

/**
 * One thing to do.
 *
 * Deliberately small. Every to-do application has its own notions — labels,
 * energy levels, recurrence rules — and a shape built around one of them would
 * be a shape the next one does not fit. What is here is what a writer looking
 * at a paper's task list needs to see.
 *
 * @since 0.3.0
 */
export interface Task {
  id: string;
  title: string;
  /** Whether it is done. A completed task is usually not returned at all. */
  done: boolean;
  /** When it is due, as the service formats it. `null` when it is not. */
  due: string | null;
  /**
   * How urgent, on a scale where **1 is the most urgent** and 4 the least.
   *
   * The scale is fixed here rather than passed through, because services
   * disagree about which end is which — Todoist's API numbers its highest
   * priority 4 — and a tab that coloured whatever number arrived would colour
   * one service's urgent tasks the way it colours another's trivial ones. A
   * provider translates into this scale; `null` where it has no notion.
   *
   * @since 0.4.0
   */
  priority: number | null;
  /** Where to open it in the service itself, when it can be opened. */
  url: string | null;
  /**
   * The task this one is a sub-task of, or `null` at the top level.
   *
   * Enough for the tab to nest a list that arrives flat, which is how every
   * service returns one.
   *
   * @since 0.4.0
   */
  parentId?: string | null;
  /**
   * Whatever longer text the task carries — Todoist's description, another
   * service's notes. `null` when it has none.
   *
   * @since 0.4.0
   */
  notes?: string | null;
  /**
   * The section of the project it sits in, where the service has sections.
   *
   * @since 0.4.0
   */
  sectionId?: string | null;
  /**
   * When it was created, as the service formats it.
   *
   * @since 0.4.0
   */
  created?: string | null;
}

/**
 * A division within a project — Todoist's sections, another service's lists.
 *
 * Optional throughout: a provider whose service has no such notion returns
 * none, and nothing offers to move a task into one.
 *
 * @since 0.4.0
 */
export interface TaskSection {
  id: string;
  name: string;
}

/** Panes, tabs and views. @since 0.1.0 */
export interface WorkspaceApi {
  /**
   * Register a view type this plugin can render.
   *
   * The factory is handed a plain `HTMLElement` to render into — deliberately,
   * so that the plugin contract does not depend on the shell's framework.
   *
   * Registering does not open anything. The view becomes a tab the user can
   * open, and where it is the home of a generated list the preview offers it
   * as one; a plugin cannot put itself on screen.
   */
  registerView(
    type: string,
    factory: (container: HTMLElement) => ViewHandle,
    options?: ViewOptions,
  ): void;

  /**
   * Open a project file in the editor, as clicking it in the file list does.
   *
   * Project-relative, forward slashes. When the project is edited joined
   * (ADR-0020) and the file is part of the document, this goes to it instead.
   * Resolves once the editor shows it. A path outside the project is refused
   * by the same check every project read makes.
   *
   * @since 0.4.0
   */
  openFile(path: string): Promise<void>;

  /**
   * The project-relative path of the file in the editor, or `null`.
   *
   * In a joined document (ADR-0020) this is the file the cursor was last in;
   * the buffer then holds every file of the document, so offsets from
   * {@link EditorApi.getText} are offsets into all of them.
   *
   * @since 0.4.0
   */
  currentFile(): string | null;

  /**
   * Whether the editor holds the whole document joined (ADR-0020) rather than
   * one file.
   *
   * @since 0.4.0
   */
  isJoined(): boolean;
}

/** How a contributed view is presented. @since 0.3.0 */
export interface ViewOptions {
  /**
   * Message key for the tab's title.
   *
   * A key rather than a string, like every other label in yaz (ADR-0011), so
   * the tab is named in the reader's language rather than the author's.
   */
  titleKey: string;
  /**
   * The generated list this view is the home of, where it is one.
   *
   * `\printglossaries` produces its pages during typesetting, so the preview
   * draws a card in its place rather than guessing at the pages. Naming a kind
   * here makes that card a way in: click it and this view opens.
   *
   * The kinds are LaTeX's, which is what the rest of the preview contract is
   * built on — see {@link Plugin.registerLatexVocabulary}.
   */
  listing?: ListingKind;
}

/** A list LaTeX generates rather than the author writing it. @since 0.3.0 */
export type ListingKind =
  | "contents"
  | "figures"
  | "tables"
  | "glossary"
  | "bibliography"
  | "index"
  /** @since 0.4.0 */
  | "theorems";

/** Handle returned by a view factory. @since 0.1.0 */
export interface ViewHandle {
  /** Called when the view is destroyed. */
  destroy(): void;
  /**
   * The document changed; draw it again.
   *
   * Optional, because a view that shows something other than the buffer has
   * nothing to do here. A view built from the document — a glossary, an index
   * — needs it, and polling for changes would be the alternative.
   *
   * @since 0.3.0
   */
  update?(): void;
}

/** The open project. @since 0.1.0 */
export interface ProjectApi {
  /** Absolute path to the project root. */
  readonly root: string;
  /** Entry document, relative to the root. */
  readonly entry: string;
  /** Compile the project. */
  compile(): Promise<CompileResult>;
}

/** Outcome of a compilation. @since 0.1.0 */
export interface CompileResult {
  /**
   * Whether a usable PDF was produced.
   *
   * Note this is not the inverse of "has errors": LaTeX frequently emits errors
   * and a PDF at the same time.
   */
  succeeded: boolean;
  /** Structured diagnostics parsed from the engine log. */
  diagnostics: CompileDiagnostic[];
}

/** A diagnostic from the compiler. @since 0.1.0 */
export interface CompileDiagnostic {
  severity: "error" | "warning" | "info";
  /** The engine's own message text. */
  message: string;
  /** Source file, when the log attributes one. */
  file?: string | undefined;
  /** 1-based line number, when the log attributes one. */
  line?: number | undefined;
}

/**
 * Zotero library access. Requires the `zotero` capability.
 *
 * The active source is exposed deliberately: silently serving results from a
 * stale exported `.bib` while presenting them as the live library would be a
 * correctness problem in a citation tool.
 *
 * @see {@link https://generalpawz.github.io/yaz/adr/0008-zotero-integration | ADR-0008}
 * @since 0.1.0
 */
export interface ZoteroApi {
  /**
   * Which source is answering, and whether it is current.
   *
   * Asynchronous because connecting is deferred until something actually asks:
   * probing a closed Zotero costs a connection timeout, and paying it during
   * startup would slow launch for every user including those who never open the
   * citation picker.
   */
  status(): Promise<ZoteroStatus>;

  /** Search the library. An empty query lists recent items. */
  search(query: string, limit?: number): Promise<ZoteroItem[]>;

  /**
   * Every passage a reader marked in an item.
   *
   * Note that not all of them are quotable — see
   * {@link ZoteroAnnotation.isQuotable}.
   */
  listAnnotations(itemKey: string): Promise<ZoteroAnnotation[]>;

  /**
   * Ensure an item exists in the project `.bib` and return its citation key.
   *
   * The project `.bib` is the compile-time source of truth, so this copies the
   * entry in rather than pointing at the library: a document has to build on a
   * co-author's machine that has never had Zotero installed.
   *
   * Calling this twice for the same item does not append a duplicate.
   */
  ensureInBibliography(
    itemKey: string,
    bibliography?: string,
    scheme?: CitationKeyScheme,
    fields?: BibliographyFields,
  ): Promise<CitationKey>;

  /** Re-probe the sources, e.g. after the user starts Zotero. */
  refresh(): Promise<void>;

  /**
   * Rewrite every entry this bridge wrote, from what Zotero says now.
   *
   * An entry copied into a `.bib` is a snapshot: correcting a title in Zotero
   * never reaches a document that already cited it. Only entries recording a
   * Zotero item are touched — a reference typed by hand has none and is left
   * exactly as it is.
   *
   * @since 0.3.0
   */
  refreshBibliography(
    bibliography?: string,
    fields?: BibliographyFields,
  ): Promise<BibliographyRefresh>;

  /**
   * Whether Zotero is on this machine at all.
   *
   * Distinct from {@link ZoteroStatus.isRunning}: a closed Zotero can be
   * started and an absent one cannot, and offering to start something that is
   * not there is worse than not offering.
   *
   * @since 0.3.0
   */
  isInstalled(): Promise<boolean>;

  /**
   * Start Zotero.
   *
   * Takes no path. Which program is run is decided in the Rust process from its
   * own discovery, never by the caller — a call that named a binary would be a
   * general-purpose process launcher reachable from a plugin
   * ({@link https://generalpawz.github.io/yaz/adr/0006-plugin-runtime-and-capabilities | ADR-0006}).
   *
   * Returns as soon as Zotero has been started, not when it is ready. Call
   * {@link ZoteroApi.refresh} once it is up.
   *
   * @since 0.3.0
   */
  launch(): Promise<void>;

  /**
   * Select the item behind a citation key in Zotero.
   *
   * Takes the key as it appears in `\cite{…}`. The item is found by Zotero's
   * own `citationKey` field, so this answers for every library — personal and
   * group — and prefers the personal copy when a work is in both.
   *
   * Takes no URL. Which link is opened is decided in the Rust process from the
   * library itself, so a plugin can make this show Zotero and nothing else
   * ({@link https://generalpawz.github.io/yaz/adr/0006-plugin-runtime-and-capabilities | ADR-0006}).
   *
   * Resolves `false` when no item carries the key, which is a normal answer: a
   * reference typed by hand into the `.bib` is not in the library.
   *
   * @since 0.4.0
   */
  reveal(citationKey: string): Promise<boolean>;

  /**
   * Open Zotero's PDF reader at the highlight behind a sentence.
   *
   * Takes the annotation keys of a `\ai[KEY]{…}` or `\proofed[KEY]{…}`
   * marker (ADR-0037). With several keys, `citationKey` picks the highlight
   * in that source; otherwise the first key that resolves is opened. Like
   * {@link ZoteroApi.reveal}, it takes no URL: the link is built in the Rust
   * process from the library itself.
   *
   * Resolves `false` when none of the keys is an annotation in the library —
   * for example because the copy has not been refreshed since it was made.
   *
   * @since 0.4.0
   */
  revealAnnotation(
    annotationKeys: string[],
    citationKey?: string | null,
  ): Promise<boolean>;

  /**
   * One highlight by its annotation key — where it is and what it says — or
   * `null` when the library has no such annotation. Opens nothing.
   *
   * @since 0.4.0
   */
  highlight(annotationKey: string): Promise<ZoteroHighlight | null>;
}

/** A highlight looked up by its annotation key. \since 0.4.0 */
export interface ZoteroHighlight {
  /** The annotation key, as written in `\ai[KEY]{…}`. */
  key: string;
  /** The PDF it is drawn on. */
  attachmentKey: string;
  /** One-based page, when it has one. */
  page: number | null;
  /** Citation key of the source, when Zotero has one. */
  citationKey: string | null;
  /** The highlighted passage. */
  text: string | null;
  /** The comment on it — for an AI highlight, why it backs the sentence. */
  comment: string | null;
  /** Its colour, e.g. `#a28ae5` for AI highlights. */
  color: string | null;
}

/**
 * Which source is serving library queries.
 *
 * Exposed deliberately: silently serving results from a stale exported `.bib`
 * while presenting them as the live library would be a correctness problem in a
 * citation tool.
 *
 * @since 0.1.0
 */
export interface ZoteroStatus {
  /**
   * `web` (since the release after 0.3.0) is the library as synced to
   * zotero.org, read with a key: what a yaz served to a browser reads when the
   * writer's Zotero is on a laptop.
   */
  kind: "better-bibtex" | "local-api" | "exported-bib" | "sqlite" | "web" | "none";
  /** Message key naming the source, for display. */
  sourceKey: string;
  /** Whether the source reflects the library as it is right now. */
  isLive: boolean;
  /**
   * Whether citation keys come from a source that owns them.
   *
   * `false` means keys are generated locally and **may not match** what a
   * collaborator's Better BibTeX produces. Worth surfacing rather than
   * discovering later in someone else's document.
   */
  keysAreAuthoritative: boolean;
  /** The data directory in use, when reading offline. */
  dataDir: string | null;
  /** Diagnostic text when no source is available. */
  detail: string | null;
  /**
   * Whether Zotero itself is running.
   *
   * Deliberately separate from {@link ZoteroStatus.isLive}. Queries read a copy
   * of the database because that is far faster and covers every library, so the
   * *source* is offline while the *data* is current — and what makes it current
   * is Zotero being the thing that last wrote the file the copy came from.
   *
   * @since 0.3.0
   */
  isRunning: boolean;
}

/** A Zotero library item. @since 0.1.0 */
export interface ZoteroItem {
  key: string;
  citationKey: string | null;
  /** Zotero's item type, e.g. `journalArticle`. */
  itemType: string;
  title: string;
  creators: string[];
  year: number | null;
  /** Journal, proceedings or book title, when the item has one. */
  container: string | null;
}

/**
 * A passage a reader marked in an attachment.
 *
 * Zotero anchors these to an attachment and the attachment to an item; that
 * indirection is resolved before it reaches a plugin, so `itemKey` is the
 * citable work rather than the PDF.
 *
 * @since 0.1.0
 */
export interface ZoteroAnnotation {
  key: string;
  /** The citable item this belongs to. */
  itemKey: string;
  kind: "highlight" | "note" | "image" | "ink" | "underline" | "other";
  /** Message key naming the kind. */
  kindKey: string;
  /** The marked text. Empty for kinds that mark a region rather than text. */
  text: string;
  /** The reader's own comment, which is not the source's words. */
  comment: string | null;
  /**
   * Highlight colour as Zotero records it, e.g. `#ffd400`.
   *
   * Readers encode meaning in colour — one for claims, another for method — so
   * a picker that discards it throws away the only organisation many libraries
   * have.
   */
  color: string | null;
  /**
   * The page label as the document assigns it, which is not always a number.
   *
   * `null` when the attachment has no pagination, rather than the placeholder
   * Zotero stores — citing page "-" is worse than citing no page.
   */
  pageLabel: string | null;
  /**
   * Whether this marks text worth offering as a quotation.
   *
   * `false` for ink and image marks, which cover a region and have no text, and
   * for notes, which are the reader's words rather than the source's — quoting
   * one as the source would misattribute it.
   */
  isQuotable: boolean;
}

/**
 * How a new bibliography entry is named.
 *
 * The trade is real and different people want different ends of it, so it is a
 * setting rather than a decision made for them:
 *
 * - `readable` — `meister2021building`, legible in the source. The Zotero item
 *   is recorded inside the entry, so re-citing matches on identity and renaming
 *   the key by hand never produces a duplicate.
 * - `item-key` — `B8IM9SU5`, Zotero's own identifier. Cannot collide, never
 *   needs a suffix, and says nothing to somebody reading the `.tex`.
 * - `better-bibtex` — whatever Better BibTeX calls it, so a key matches a
 *   co-author's exactly. Falls back to `readable` when BBT is not answering.
 *
 * @since 0.3.0
 */
export type CitationKeyScheme = "readable" | "item-key" | "better-bibtex";

/**
 * Which of Zotero's metadata is written into an entry.
 *
 * Zotero holds far more than a citation needs, and which of it a style prints
 * depends on the style. Everything is written by default, because biber ignores
 * a field the style does not print — the cost of too much is a longer file, and
 * the cost of too little is a reference that loses its publisher when the
 * author changes style.
 *
 * @since 0.3.0
 */
export interface BibliographyFields {
  /** Publisher, place and edition. */
  publication: boolean;
  /** Volume, issue and pages. */
  location: boolean;
  /** DOI, ISBN and URL. */
  identifiers: boolean;
  /** The abstract, which almost no style prints. */
  summary: boolean;
}

/** What a refresh changed. @since 0.3.0 */
export interface BibliographyRefresh {
  /** How many entries were rewritten. */
  updated: number;
  /** Citation keys whose Zotero item was not found, left untouched. */
  missing: string[];
  /** Which file was walked. */
  bibliography: string;
}

/** The outcome of ensuring an item is citable from this project. @since 0.1.0 */
export interface CitationKey {
  /** The key to use in `\cite{...}`. */
  key: string;
  /** Whether this call appended the entry. */
  added: boolean;
  /** The bibliography file, relative to the project root. */
  bibliography: string;
  /** Whether the key came from a source that owns citation keys. */
  isAuthoritative: boolean;
}

/**
 * Chooser dialogs.
 *
 * A plugin could build one out of raw DOM — it has the access — but then every
 * plugin's picker would look and behave differently, and none of them would
 * follow the theme or the keyboard conventions. This is the shared one.
 *
 * @since 0.1.0
 */
export interface UiApi {
  /**
   * Present a list and resolve with the chosen value, or `null` if dismissed.
   *
   * @typeParam T - the value carried by each row, returned as chosen.
   */
  pick<T>(options: PickerOptions<T>): Promise<T | null>;
}

/** Configuration for {@link UiApi.pick}. @since 0.1.0 */
export interface PickerOptions<T> {
  /** Message key for the dialog title. */
  titleKey: string;
  /** Message key for the filter field's placeholder. */
  placeholderKey?: string | undefined;
  /** Message key shown when there is nothing to choose from. */
  emptyKey?: string | undefined;
  /**
   * What the filter starts with.
   *
   * For a picker opened *about* something — a drop that could not be
   * identified, a search result being confirmed — so the row the user wants is
   * usually the first one rather than something they retype.
   *
   * @since 0.3.0
   */
  query?: string | undefined;
  /**
   * The rows.
   *
   * A function is called on every keystroke and is how a picker searches a
   * library too large to send at once; an array is filtered locally.
   */
  items: PickerItem<T>[] | ((query: string) => Promise<PickerItem<T>[]>);
}

/**
 * One row in a picker.
 *
 * The text fields here are **data, not interface copy** — a paper's title, an
 * author's name, a highlighted sentence — so they are strings rather than
 * message keys. This is the one place that distinction matters: a title must not
 * be translated, and there is no catalogue that could contain it.
 *
 * @since 0.1.0
 */
export interface PickerItem<T> {
  /** Returned by {@link UiApi.pick} when this row is chosen. */
  value: T;
  /** Primary text. */
  label: string;
  /**
   * Secondary text, shown beside the label.
   *
   * Written `| undefined` rather than plain optional so that a caller under
   * `exactOptionalPropertyTypes` can pass a value that may be absent — which is
   * what building a row from library data always looks like.
   */
  description?: string | undefined;
  /** Longer text, shown beneath. */
  detail?: string | undefined;
  /**
   * A colour to accent the row with, e.g. a highlight's own colour.
   *
   * The one sanctioned exception to "no literal colours" (ADR-0010): this is a
   * value that came out of the user's data, not a design decision, and no theme
   * token could represent it.
   */
  accentColor?: string | undefined;
}

/**
 * Obsidian vault access. Requires the `obsidian` capability.
 *
 * The vault is read-only. @since 0.1.0
 */
export interface ObsidianApi {
  /** Absolute path to the vault root, or `null` if none is configured. */
  readonly root: string | null;
  /** List note paths, relative to the vault root. */
  listNotes(): Promise<string[]>;
  /** Translate a note to LaTeX using the project's mapping. */
  translate(notePath: string): Promise<string>;
}

/**
 * A text format a plugin teaches the editor about.
 *
 * # Why the language is loaded rather than given
 *
 * `load` is called the first time a file of this format is opened, and not
 * before. A plugin that handed over its language at registration would have
 * that language in the startup bundle for every user who never opens the
 * format — which is the whole cost the plugin system exists to avoid, paid at
 * the moment a plugin is installed rather than the moment it is used.
 *
 * @since 0.3.0
 */
export interface FormatContribution {
  /** Stable identifier, e.g. `markdown`. Unique across plugins. */
  id: string;
  /** Extensions that name it, without the dot. Matched case-insensitively. */
  extensions: string[];
  /** Message key for the format's name, as settings lists it. */
  nameKey: string;
  /**
   * Load the language support, once, when it is first needed.
   *
   * Returns a CodeMirror `Extension`. Typed as `unknown` here for the same
   * reason {@link EditorExtension} is: the API does not make CodeMirror part
   * of its own public contract, so that a later editor core is a change to
   * yaz rather than a break for every plugin.
   */
  load(): Promise<unknown>;
  /**
   * Load a preview of this format, for the editor's preview mode.
   *
   * A preview is decorations over the same buffer, never a second document
   * ([ADR-0004]) — the text on screen *is* the file, so it stays editable and
   * the markup comes back wherever the caret is.
   *
   * # yaz decides when it is on, not you
   *
   * The extension returned here is mounted while preview is on for a buffer of
   * this format and unmounted when it is off. There is deliberately nothing to
   * read: a plugin that had to ask "is preview on" would be a plugin that could
   * get the answer wrong, and two of them could disagree about it. Write the
   * decorations as though preview were always on, and let them be taken away.
   *
   * Absent means the format has no preview, and yaz greys the switch for it
   * rather than offering one that does nothing.
   *
   * Returns a CodeMirror `Extension`, typed as `unknown` for the same reason
   * {@link load} is.
   *
   * @since 0.5.0
   */
  preview?: (() => Promise<unknown>) | undefined;
}

/**
 * Something dropped on the editor, offered to a plugin.
 *
 * The flavours are what the drag actually carried, unchanged. That matters for
 * the case this exists for: dragging out of a reference manager gives you a
 * formatted string in `text/plain` and the machine-readable version of the same
 * thing in `text/html`, and only the second one can be turned into a citation
 * that a compiler will resolve.
 *
 * @since 0.3.0
 */
export interface DroppedData {
  /** What the drag carried, keyed by MIME type. */
  readonly flavours: Readonly<Record<string, string>>;
  /** Convenience for `flavours["text/plain"]`, or the empty string. */
  readonly text: string;
  /** Where in the buffer it was dropped, as an offset into the raw source. */
  readonly at: number;
  /**
   * Pictures the drag carried, already read off the transfer.
   *
   * Read eagerly rather than handed over as a `DataTransfer`, because that is
   * emptied the moment the drop event returns — an asynchronous handler asking
   * for it later finds nothing. Empty for a drag that carried no image.
   *
   * Zotero puts the picture of an image annotation here alongside the citation
   * text, which is what lets a marked figure arrive as a figure.
   *
   * @since 0.4.0
   */
  readonly images: readonly DroppedImage[];
}

/** A picture a drag carried. @since 0.4.0 */
export interface DroppedImage {
  /** The MIME type, e.g. `image/png`. */
  readonly type: string;
  /** The bytes. */
  readonly bytes: Uint8Array;
}

/**
 * Turns a drop into text, or declines it.
 *
 * Returning `null` — including for anything unrecognised — passes the drop on
 * to the next handler and finally to the editor's own plain-text insertion.
 * Declining is the normal case and costs nothing.
 *
 * @since 0.3.0
 */
export interface DropHandler {
  /**
   * Which MIME types this wants to be offered.
   *
   * A filter rather than a courtesy: a handler is only called when the drop
   * carries one of these, so dragging a file onto the editor does not wake
   * every citation plugin installed.
   */
  readonly flavours: readonly string[];
  /** The LaTeX to insert, or `null` to decline. */
  handle(dropped: DroppedData): Promise<string | null> | string | null;
}

/** An editor extension: a completion source, decoration, or diagnostic provider. @since 0.1.0 */
export interface EditorExtension {
  kind: "completion" | "decoration" | "diagnostic";
  /** Implementation, typed per `kind` in a future release. */
  provider: unknown;
}

/**
 * What a package's commands and environments mean.
 *
 * The shapes are deliberately a small closed vocabulary rather than a callback
 * that draws: yaz owns the drawing, and a rendering it does not recognise is
 * ignored rather than trusted. That is what keeps one plugin from making the
 * preview slow or wrong for the whole document.
 *
 * \since 0.3.0
 */
export interface LatexVocabulary {
  /** Commands, by name without the backslash. */
  commands?: Record<string, LatexRendering>;
  /** Environments, by the name in `\begin{...}`. */
  environments?: Record<string, LatexEnvironmentRendering>;
}

/** How one command is drawn. \since 0.3.0 */
export type LatexRendering =
  /** As the number or title of what it names. */
  | { kind: "reference" }
  /** As the bibliography's short form. */
  | { kind: "citation" }
  /** As the glossary entry it names. */
  | { kind: "glossary"; plural?: boolean; capital?: boolean; long?: boolean }
  /**
   * Wrapped in the document language's quotation marks.
   *
   * `leading` counts the brace arguments in front of the passage that are not
   * part of it — the language in `\foreignquote{english}{shall}`.
   * \since 0.4.0
   */
  | { kind: "quotation"; leading?: number }
  /**
   * A number with its unit, drawn as one piece: `\qty{19}{\percent}`.
   *
   * `numbers` brace arguments are figures; with `unit`, one more names what
   * they are counted in, and each command in it is drawn as the `symbol` it
   * is declared to be. \since 0.4.0
   */
  | { kind: "quantity"; numbers: number; unit: boolean }
  /**
   * A character the keyboard does not have, or a unit's sign. \since 0.4.0
   *
   * Replaced by `text` rather than hidden: it is content, not markup.
   */
  | { kind: "symbol"; text: string }
  /**
   * Declares a numbered statement, as `\newtheorem` does. \since 0.4.0
   *
   * yaz then reads the declaration — the name, the title, what it is numbered
   * within — and draws the environment it makes with its title and number.
   * Both the kernel's argument order and a `[key=value]` list are understood.
   */
  | { kind: "theorem" }
  /** With its letters spaced out. */
  | { kind: "tracking" }
  /** Styled, with the markup hidden. */
  | { kind: "inline"; className: string }
  /** Hidden: it produces no words. */
  | { kind: "silent" }
  /** Hidden, along with the arguments it takes. */
  | { kind: "setting"; braces: number }
  /** Standing in for a generated list. */
  | { kind: "listing"; listing: LatexListing; braces?: number }
  /** Ending the page. */
  | { kind: "pagebreak" };

/** The generated lists a command can stand for. \since 0.3.0 */
export type LatexListing =
  | "contents"
  | "figures"
  | "tables"
  | "glossary"
  | "bibliography"
  | "index"
  /** \since 0.4.0 */
  | "theorems";

/** How one environment is drawn. \since 0.3.0 */
export type LatexEnvironmentRendering =
  /** Arrangement only: its `\begin` and `\end` lines are hidden. */
  | { kind: "structural" }
  /** A list, whose items get markers. */
  | { kind: "list" }
  /** A table, drawn from its source. `columnArguments` come before the spec. */
  | { kind: "table"; columnArguments: number }
  /** Mathematics, typeset whole. */
  | { kind: "math" }
  /** A float, which carries a number and a caption. */
  | { kind: "float"; counts: "figure" | "table" }
  /** Turns the paper it sits on. */
  | { kind: "turned" }
  /** Sets its contents apart as quoted. */
  | { kind: "quote" }
  /**
   * Set exactly as written, markup and all. \since 0.3.0
   *
   * The one environment where *not* rendering is the rendering: inside
   * `lstlisting` a backslash is a backslash, and a preview that drew
   * `	extbf` as bold there would show something the compiler will not print.
   */
  | { kind: "verbatim" }
  /**
   * A picture the compiler draws from instructions. \since 0.4.0
   *
   * Nothing in the source says what it will look like, so a card stands where
   * it will be.
   */
  | { kind: "drawing" };

/**
 * A tool an agent can call. \since 0.3.0
 *
 * The name must match one in the manifest's `provides.tools`.
 */
export interface ToolContribution {
  /** Unqualified — `search`, not `zotero.search`. yaz namespaces it. */
  name: string;
  /**
   * Message key for what the tool does.
   *
   * Read by a person deciding whether to switch MCP on, and by the agent
   * deciding whether to call it — so it is a sentence, not a label.
   */
  descriptionKey: string;
  /**
   * JSON Schema for the arguments, as an agent will be shown it.
   *
   * Omitted means a tool that takes none.
   */
  schema?: Record<string, unknown>;
  /**
   * Do the thing, and return what the agent should see.
   *
   * Throwing is how a tool reports failure: the message reaches the agent as
   * an error rather than as a result that happens to say "error".
   */
  run(argumentsGiven: Record<string, unknown>): Promise<unknown> | unknown;
}

/** A settings tab contributed by a plugin. \since 0.1.0 */
export interface SettingsTab {
  /** Message key for the tab title. */
  titleKey: string;
  /**
   * Render into the supplied container.
   *
   * A plain `HTMLElement` and nothing else, for the same reason a contributed
   * view gets one: the shell's framework is the shell's business, and a plugin
   * written against it would break the first time the shell changed its mind.
   */
  render(container: HTMLElement): void;
}

/**
 * Where a plugin keeps what it needs to remember.
 *
 * Namespaced by plugin, and the namespace is the runtime's to decide rather
 * than the caller's — a plugin reads its own settings and has no way to name
 * another's. Persisted with the application's settings, so they survive a
 * restart and a plugin update.
 *
 * The shape is the plugin's own: yaz stores JSON and never interprets it.
 *
 * @since 0.3.0
 */
export interface SettingsApi {
  /** What was stored, or `undefined` on first run. */
  get<T = unknown>(): Promise<T | undefined>;
  /** Store it, replacing whatever was there. */
  set(value: unknown): Promise<void>;
  /**
   * The same, but stored with the open project rather than with the install.
   *
   * For what belongs to the work rather than to the machine: which Todoist
   * project a paper is linked to is a fact about the paper, and it should
   * travel with it rather than be re-made on every machine the author opens it
   * on. Kept in `yaz.toml` beside the engine and the pane layout.
   *
   * Resolves to `undefined` when no project is open.
   *
   * @since 0.3.0
   */
  readonly forProject: {
    get<T = unknown>(): Promise<T | undefined>;
    set(value: unknown): Promise<void>;
  };
}
