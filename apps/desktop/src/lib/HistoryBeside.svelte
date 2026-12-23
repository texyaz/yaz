<!--
  The history, beside the text.

  A version list was a tab of its own: a list of messages on one side of the
  window and the text they were about on the other, with nothing to connect
  them but "show what changed" as a unified diff. The question a history is
  opened to answer is "what did this text look like, and what changed in it",
  and that is answered in the text.

  So this lies over the editor while it is open: the file as a version had
  it, with what that version added and took away marked in place, and the
  versions in a column to the right, by day.

  # Not the buffer

  The editor is still mounted underneath and its buffer is untouched
  (ADR-0004, ADR-0044). What is shown here is read from the history and drawn
  as text; nothing typed, nothing saved. Going back to a version is a button,
  and it goes through the same restore the History tab uses.
-->
<script lang="ts">
  import { t, locale } from "./i18n";
  import * as ipc from "./ipc";
  import type { Commit, FileChange } from "./ipc";
  import { countChanges, textDiff, type Part } from "./history/textDiff";

  interface Props {
    /** The project. */
    root: string;
    /** Every recorded version, most recent first. */
    commits: Commit[];
    /** The file open in the editor, which is the one shown first. */
    file: string | null;
    /** Whether yaz may restore here (it records versions, or reads a repository). */
    canRestore: boolean;
    onclose: () => void;
    /** Put the whole project back to a version. */
    onrestoreproject: (commit: Commit) => void;
    /** A file was put back: whoever shows it must read it again. */
    onrestored: (path: string) => void;
    onerror: (error: unknown) => void;
  }

  let {
    root,
    commits,
    file,
    canRestore,
    onclose,
    onrestoreproject,
    onrestored,
    onerror,
  }: Props = $props();

  /** Only versions that changed the open file, or all of them. */
  let onlyFile = $state(false);
  let ofFile = $state<Commit[] | null>(null);
  /** The version shown. */
  let chosen = $state<Commit | null>(null);
  /** A second version, to compare the chosen one with (shift-click). */
  let against = $state<Commit | null>(null);
  /** The files the chosen version changed. */
  let changed = $state<FileChange[]>([]);
  /** Which of them is shown. */
  let shown = $state<string | null>(null);
  let parts = $state<Part[]>([]);
  let loading = $state(false);
  let busy = $state(false);
  /** Not text, too large, or not in that version. */
  let unreadable = $state(false);

  const listed = $derived(onlyFile && ofFile ? ofFile : commits);

  $effect(() => {
    if (!onlyFile || !file) return;
    const path = file;
    void ipc
      .vcsHistoryOf(root, path)
      .then((found) => (ofFile = found))
      .catch(onerror);
  });

  // The most recent version first, when the list arrives.
  $effect(() => {
    if (!chosen && listed.length > 0) void choose(listed[0]!, false);
  });

  /** Versions under the day they were recorded on. */
  const days = $derived.by(() => {
    const out: { label: string; commits: Commit[] }[] = [];
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86_400_000).toDateString();
    for (const commit of listed) {
      const when = new Date(commit.timestamp);
      const key = when.toDateString();
      const label =
        key === today
          ? t("history-today")
          : key === yesterday
            ? t("history-yesterday")
            : when.toLocaleDateString(locale(), {
                weekday: "short",
                day: "numeric",
                month: "long",
                year: "numeric",
              });
      const last = out[out.length - 1];
      if (last && last.label === label) last.commits.push(commit);
      else out.push({ label, commits: [commit] });
    }
    return out;
  });

  function time(commit: Commit): string {
    return new Date(commit.timestamp).toLocaleTimeString(locale(), {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  /** The version recorded just before one, in the full history. */
  function before(commit: Commit): Commit | null {
    const at = commits.findIndex((each) => each.id === commit.id);
    return at >= 0 ? (commits[at + 1] ?? null) : null;
  }

  async function choose(commit: Commit, compare: boolean) {
    if (compare && chosen && chosen.id !== commit.id) {
      against = commit;
    } else {
      chosen = commit;
      against = null;
    }
    const version = chosen!;
    try {
      changed = await ipc.vcsFilesChanged(root, version.id);
    } catch (error) {
      changed = [];
      onerror(error);
    }
    if (chosen?.id !== version.id) return;
    // The open file where this version touched it; else the first text it did.
    const paths = changed.map((change) => change.path);
    const keep = shown && (against || paths.includes(shown)) ? shown : null;
    shown =
      keep ??
      (file && paths.includes(file) ? file : null) ??
      paths.find((path) => /\.(tex|bib|md|txt|sty|cls)$/i.test(path)) ??
      (against ? file : null) ??
      paths[0] ??
      file;
    await load();
  }

  /** Read the two texts and work out what changed between them. */
  async function load() {
    const version = chosen;
    const path = shown;
    if (!version || !path) {
      parts = [];
      return;
    }
    loading = true;
    unreadable = false;
    try {
      // Two versions picked: the older against the newer. One: against the
      // version before it.
      let newer = version;
      let older = against ?? before(version);
      if (against && new Date(against.timestamp) > new Date(version.timestamp)) {
        newer = against;
        older = version;
      }
      const [now, then] = await Promise.all([
        ipc.vcsFileAt(root, newer.id, path),
        older ? ipc.vcsFileAt(root, older.id, path) : Promise.resolve(""),
      ]);
      if (chosen?.id !== version.id || shown !== path) return;
      if (now === null && then === null) {
        unreadable = true;
        parts = [];
      } else {
        parts = textDiff(then ?? "", now ?? "");
      }
    } catch (error) {
      parts = [];
      onerror(error);
    } finally {
      loading = false;
    }
  }

  const counts = $derived(countChanges(parts));

  /** Most files the picker lists. */
  const FILE_LIMIT = 200;

  /**
   * The files to pick from: every one for an ordinary version; for one that
   * touched thousands (a folder of data moved), the texts, which is what
   * there is to read here.
   */
  const pickable = $derived.by(() => {
    if (changed.length <= FILE_LIMIT) return changed;
    return changed
      .filter((change) => /\.(tex|bib|md|txt|sty|cls|bst)$/i.test(change.path))
      .slice(0, FILE_LIMIT);
  });

  async function restoreFile() {
    if (!chosen || !shown) return;
    busy = true;
    try {
      await ipc.vcsRestoreFile(root, chosen.id, shown);
      onrestored(shown);
    } catch (error) {
      onerror(error);
    } finally {
      busy = false;
    }
  }

  let page = $state<HTMLDivElement>();
  /** Bring the first change into view once a version is drawn. */
  $effect(() => {
    void parts;
    queueMicrotask(() =>
      page?.querySelector("ins, del")?.scrollIntoView({ block: "center" }),
    );
  });
</script>

<div class="history">
  <div class="split">
  <div class="text">
    <header>
      {#if changed.length > 1 || (shown && !changed.some((c) => c.path === shown))}
        <select
          aria-label={t("history-file")}
          value={shown ?? ""}
          onchange={(event) => {
            shown = event.currentTarget.value;
            void load();
          }}
        >
          {#if shown && !pickable.some((change) => change.path === shown)}
            <option value={shown}>{shown}</option>
          {/if}
          {#each pickable as change (change.path)}
            <option value={change.path}>{change.path}</option>
          {/each}
        </select>
      {:else}
        <span class="name">{shown ?? ""}</span>
      {/if}
      {#if chosen}
        <span class="what">
          {#if against}
            {t("history-comparing", { a: chosen.shortId, b: against.shortId })}
          {:else}
            {t("history-changes", { added: counts.added, removed: counts.removed })}
          {/if}
        </span>
      {/if}
      <span class="spacer"></span>
      {#if canRestore && chosen && shown && !against}
        <button type="button" disabled={busy} onclick={() => void restoreFile()}>
          {t("history-restore-file")}
        </button>
        <button type="button" disabled={busy} onclick={() => onrestoreproject(chosen!)}>
          {t("history-restore-project")}
        </button>
      {/if}
      <button type="button" class="primary" onclick={onclose}>{t("history-back")}</button>
    </header>

    <div class="page" bind:this={page}>
      {#if loading}
        <p class="note">{t("history-loading")}</p>
      {:else if unreadable}
        <p class="note">{t("history-unreadable")}</p>
      {:else if !chosen}
        <p class="note">{t("vcs-empty")}</p>
      {:else}
        <pre>{#each parts as part, index (index)}{#if part.kind === "added"}<ins>{part.text}</ins>{:else if part.kind === "removed"}<del>{part.text}</del>{:else}{part.text}{/if}{/each}</pre>
      {/if}
    </div>
  </div>

  <aside class="versions">
    <div class="scope">
      <button type="button" class:on={!onlyFile} onclick={() => (onlyFile = false)}>
        {t("history-all-files")}
      </button>
      <button
        type="button"
        class:on={onlyFile}
        disabled={!file}
        onclick={() => (onlyFile = true)}
      >
        {t("history-this-file")}
      </button>
    </div>
    <p class="hint">{t("history-compare-hint")}</p>
    {#if listed.length === 0}
      <p class="note">{t("vcs-empty")}</p>
    {/if}
    {#each days as day (day.label)}
      <h3>{day.label}</h3>
      <ul>
        {#each day.commits as commit (commit.id)}
          <li>
            <button
              type="button"
              class="version"
              class:chosen={chosen?.id === commit.id}
              class:against={against?.id === commit.id}
              onclick={(event) => void choose(commit, event.shiftKey)}
            >
              <span class="summary">{commit.summary}</span>
              <span class="meta">{time(commit)} · {commit.author}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/each}
  </aside>
</div>
</div>

<style>
  .history {
    position: absolute;
    inset: 0;
    z-index: 6;
    background: var(--yaz-bg-primary);
    /* Sized by the pane it lies over, not by the window: the editor is one
       of several panes, and a wide window can still give it a narrow one. */
    container-type: inline-size;
  }

  /* The row itself is inside the container: a container's own query cannot
     restyle the container. */
  .split {
    display: flex;
    block-size: 100%;
  }

  /* A narrow pane: the versions go above the text as a short list, so the
     text keeps the whole width. Beside it they left a column of a few words. */
  @container (max-width: 44rem) {
    .split {
      flex-direction: column-reverse;
    }

    .versions {
      inline-size: auto;
      max-block-size: 38%;
      border-inline-start: 0;
      border-block-end: 1px solid var(--yaz-border);
    }

    .hint {
      display: none;
    }
  }

  .text {
    flex: 1;
    min-inline-size: 0;
    min-block-size: 0;
    display: flex;
    flex-direction: column;
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--yaz-space-1) var(--yaz-space-2);
    padding: var(--yaz-space-1) var(--yaz-space-3);
    border-block-end: 1px solid var(--yaz-border);
    background: var(--yaz-bg-secondary);
    font-size: var(--yaz-font-size-sm);
  }

  .name {
    font-weight: 600;
  }

  .what {
    color: var(--yaz-text-muted);
  }

  .spacer {
    flex: 1;
  }

  header button,
  header select,
  .scope button {
    font: inherit;
    padding: 2px var(--yaz-space-2);
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  header button {
    white-space: nowrap;
  }

  header select {
    flex: 0 1 22rem;
    min-inline-size: 8rem;
  }



  header .primary,
  .scope .on {
    color: var(--yaz-accent);
    border-color: var(--yaz-accent);
  }

  .page {
    flex: 1;
    overflow: auto;
    padding: var(--yaz-space-3) var(--yaz-space-4);
  }

  pre {
    margin: 0;
    font-family: var(--yaz-font-mono);
    font-size: var(--yaz-font-size-sm);
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  ins {
    text-decoration: none;
    background: color-mix(in srgb, var(--yaz-success) 24%, transparent);
  }

  del {
    color: var(--yaz-text-muted);
    background: color-mix(in srgb, var(--yaz-error) 18%, transparent);
  }

  .versions {
    flex: none;
    inline-size: 17rem;
    overflow-y: auto;
    border-inline-start: 1px solid var(--yaz-border);
    background: var(--yaz-bg-secondary);
    font-size: var(--yaz-font-size-sm);
  }

  .scope {
    display: flex;
    gap: var(--yaz-space-1);
    padding: var(--yaz-space-2);
  }

  .hint,
  .note {
    margin: 0;
    padding: 0 var(--yaz-space-2) var(--yaz-space-2);
    color: var(--yaz-text-muted);
  }

  .note {
    padding: var(--yaz-space-4);
  }

  h3 {
    margin: 0;
    padding: var(--yaz-space-2);
    font-size: var(--yaz-font-size-sm);
    font-weight: 600;
    color: var(--yaz-text-secondary);
    border-block-start: 1px solid var(--yaz-border);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .version {
    display: flex;
    flex-direction: column;
    gap: 2px;
    inline-size: 100%;
    padding: var(--yaz-space-1) var(--yaz-space-2);
    text-align: start;
    font: inherit;
    color: var(--yaz-text-primary);
    background: none;
    border: 0;
    border-inline-start: 3px solid transparent;
    cursor: pointer;
  }

  .version:hover {
    background: var(--yaz-bg-hover);
  }

  .version.chosen {
    border-inline-start-color: var(--yaz-accent);
    background: var(--yaz-bg-primary);
  }

  .version.against {
    border-inline-start-color: var(--yaz-text-muted);
    background: var(--yaz-bg-primary);
  }

  .summary {
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .meta {
    color: var(--yaz-text-muted);
  }

  @media (max-width: 720px) {
    .versions {
      inline-size: 11rem;
    }
  }
</style>
