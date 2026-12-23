<!--
  The version history, as a workspace tab.

  A project that is a git repository already has its history, so the tab shows
  it straight away — no switch, no second history beside it — together with
  the files that changed since the last version, each with its diff.

  Saving a version names its files: by default the texts that changed, never
  new data that happens to be lying in the folder. Where `yaz.toml` says
  somebody else records versions (`commits = "paper"`), yaz only reads.

  Restoring is offered per version, and only where yaz records versions
  itself: rewriting the files of a repository somebody else commits is not
  yaz's to do. It never rewrites history either: it puts the files back and
  leaves the recorded versions alone.
-->
<script lang="ts">
  import { t } from "./i18n";
  import type { Commit, FileChange, VcsStatus } from "./ipc";
  import type { Person } from "./person";
  import { chosenByDefault, diffLines, ordered, type DiffLine } from "./vcs/changes";

  interface Props {
    status: VcsStatus | null;
    commits: Commit[];
    changes: FileChange[];
    busy: boolean;
    /** Whom a version is saved as; nobody means the machine's own identity. */
    person: Person | null;
    /** Raised to open the form for a version, from the ribbon or a shortcut. */
    composeRequest: number;
    onenable: () => void;
    onrestore: (commit: Commit) => void;
    oncommit: (message: string, paths: string[]) => void;
    onrefresh: () => void;
    ondiff: (path: string) => Promise<string>;
    onopen: (path: string) => void;
    /** Show the versions beside the text, with what each changed marked in it. */
    onbeside?: (() => void) | undefined;
  }

  let {
    status,
    commits,
    changes,
    busy,
    person,
    composeRequest,
    onenable,
    onrestore,
    oncommit,
    onrefresh,
    ondiff,
    onopen,
    onbeside,
  }: Props = $props();

  /** Whether there is a history to read: recorded by yaz, or a repository. */
  const readable = $derived(Boolean(status?.enabled || status?.initialised));
  /** Whether yaz may record a version here. */
  const canCommit = $derived(readable && !status?.keeper);
  const listed = $derived(ordered(changes));

  let composing = $state(false);
  let message = $state("");
  let chosen = $state(new Set<string>());

  /** The diff on show, by path. */
  let opened = $state<string | null>(null);
  let diff = $state<DiffLine[] | null>(null);
  let diffFailed = $state(false);

  function compose() {
    if (!canCommit) return;
    chosen = chosenByDefault(changes);
    message = "";
    composing = true;
  }

  // The ribbon and the shortcut ask from outside, by raising the number.
  let seen = 0;
  $effect(() => {
    if (composeRequest > seen) {
      seen = composeRequest;
      compose();
    }
  });

  function toggle(path: string) {
    const next = new Set(chosen);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    chosen = next;
  }

  function submit() {
    if (chosen.size === 0) return;
    oncommit(message.trim(), [...chosen]);
    composing = false;
  }

  async function show(path: string) {
    if (opened === path) {
      opened = null;
      diff = null;
      return;
    }
    opened = path;
    diff = null;
    diffFailed = false;
    try {
      const text = await ondiff(path);
      if (opened === path) diff = diffLines(text);
    } catch {
      if (opened === path) diffFailed = true;
    }
  }

  const MARK: Record<FileChange["kind"], string> = {
    added: "A",
    modified: "M",
    deleted: "D",
    other: "R",
  };

  /**
   * A timestamp a person can read.
   *
   * The backend hands over ISO-8601 rather than a formatted string, so the
   * locale in force at render time decides — not the one that happened to be
   * active when the version was recorded.
   */
  function when(timestamp: string): string {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return timestamp;
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }
</script>

<div class="history">
  {#if !readable}
    <div class="empty">
      <p>{t("vcs-off-explains")}</p>
      <button type="button" onclick={onenable} disabled={busy || !status?.available}>
        {t("vcs-enable")}
      </button>
      {#if status && !status.available}
        <p class="hint">{t("vcs-unavailable")}</p>
      {/if}
    </div>
  {:else}
    <header class="bar">
      <span class="state">
        {#if status?.branch}<code class="branch">{status.branch}</code>{/if}
        {t("vcs-version-count", { count: commits.length })}
      </span>
      <button type="button" class="quiet" onclick={onrefresh} disabled={busy}>
        {t("vcs-refresh")}
      </button>
      {#if canCommit}
        <button
          type="button"
          onclick={compose}
          disabled={busy || changes.length === 0 || composing}
        >
          {t("vcs-commit-with-message")}
        </button>
      {/if}
    </header>

    {#if status?.keeper}
      <p class="note">{t("vcs-kept-by", { who: status.keeper })}</p>
    {:else if !status?.enabled}
      <p class="note">{t("vcs-own-repository")}</p>
    {/if}

    <div class="scroll">
      {#if composing}
        <form
          class="compose"
          onsubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <h3>{t("vcs-commit-title")}</h3>
          <p class="who">
            {person
              ? t("vcs-commit-as", {
                  name: person.name,
                  email: person.email ?? "",
                })
              : t("vcs-commit-as-machine")}
          </p>
          <div class="pick">
            <button type="button" class="link" onclick={() => (chosen = chosenByDefault(changes))}>
              {t("vcs-choose-texts")}
            </button>
            <button
              type="button"
              class="link"
              onclick={() => (chosen = new Set(changes.map((change) => change.path)))}
            >
              {t("vcs-choose-all")}
            </button>
            <button type="button" class="link" onclick={() => (chosen = new Set())}>
              {t("vcs-choose-none")}
            </button>
          </div>
          <ul class="choices">
            {#each listed as change (change.path)}
              <li>
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.has(change.path)}
                    onchange={() => toggle(change.path)}
                  />
                  <span class="mark {change.kind}">{MARK[change.kind]}</span>
                  <span class="path">{change.path}</span>
                </label>
              </li>
            {/each}
          </ul>
          <textarea
            rows="2"
            bind:value={message}
            placeholder={t("vcs-commit-placeholder")}
          ></textarea>
          <p class="hint quiet-hint">{t("vcs-commit-hint")}</p>
          <div class="actions">
            <button type="button" class="quiet" onclick={() => (composing = false)}>
              {t("vcs-commit-cancel")}
            </button>
            <button type="submit" disabled={busy || chosen.size === 0}>
              {t("vcs-commit-save", { count: chosen.size })}
            </button>
          </div>
        </form>
      {/if}

      <h3 class="section">{t("vcs-changes", { count: changes.length })}</h3>
      {#if changes.length === 0}
        <p class="empty-line">{t("vcs-no-changes")}</p>
      {:else}
        <ul class="changes">
          {#each listed as change (change.path)}
            <li>
              <div class="change" class:open={opened === change.path}>
                <button
                  type="button"
                  class="row"
                  title={t("vcs-show-diff")}
                  onclick={() => void show(change.path)}
                >
                  <span class="mark {change.kind}">{MARK[change.kind]}</span>
                  <span class="path">{change.path}</span>
                </button>
                {#if change.kind !== "deleted"}
                  <button type="button" class="link" onclick={() => onopen(change.path)}>
                    {t("vcs-open-file")}
                  </button>
                {/if}
              </div>
              {#if opened === change.path}
                {#if diffFailed}
                  <p class="empty-line">{t("vcs-diff-failed")}</p>
                {:else if diff === null}
                  <p class="empty-line">…</p>
                {:else if diff.length === 0}
                  <p class="empty-line">{t("vcs-diff-empty")}</p>
                {:else}
                  <pre class="diff">{#each diff as line, index (index)}<span
                        class={line.kind}>{line.text}
</span>{/each}</pre>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      <h3 class="section">{t("vcs-versions")}</h3>
      {#if onbeside && commits.length > 0}
        <button type="button" class="beside" onclick={onbeside}>
          {t("history-open-beside")}
        </button>
      {/if}
      {#if commits.length === 0}
        <p class="empty-line">{t("vcs-empty")}</p>
      {:else}
        <ul class="commits">
          {#each commits as commit, index (commit.id)}
            <li class="commit" class:current={index === 0}>
              <div class="line">
                <span class="summary" title={commit.summary}>{commit.summary}</span>
                {#if status?.enabled && !status.keeper}
                  <button
                    type="button"
                    class="restore"
                    disabled={busy || status.dirty}
                    title={status.dirty ? t("vcs-error-would-lose-changes") : t("vcs-restore")}
                    onclick={() => onrestore(commit)}
                  >
                    {t("vcs-restore")}
                  </button>
                {/if}
              </div>
              <div class="meta">
                <code>{commit.shortId}</code>
                <span>{commit.author}</span>
                <span>{when(commit.timestamp)}</span>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</div>

<style>
  .beside {
    margin: 0 var(--yaz-space-3) var(--yaz-space-2);
    padding: 2px var(--yaz-space-2);
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-accent);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-accent);
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  .history {
    block-size: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--yaz-bg-primary);
  }

  .bar {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    padding: var(--yaz-space-2) var(--yaz-space-3);
    border-block-end: 1px solid var(--yaz-border);
    background: var(--yaz-bg-secondary);
  }

  .state {
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-secondary);
    margin-inline-end: auto;
    display: flex;
    gap: var(--yaz-space-2);
    align-items: baseline;
    min-inline-size: 0;
  }

  .branch {
    color: var(--yaz-text-primary);
  }

  .bar button,
  .empty button,
  .actions button {
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-tertiary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-md);
    padding: var(--yaz-space-1) var(--yaz-space-3);
    cursor: pointer;
  }

  .bar button.quiet,
  .actions button.quiet {
    background: none;
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .note {
    margin: 0;
    padding: var(--yaz-space-2) var(--yaz-space-3);
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-muted);
    border-block-end: 1px solid var(--yaz-border);
  }

  .scroll {
    flex: 1;
    overflow-y: auto;
  }

  .empty {
    padding: var(--yaz-space-4);
    color: var(--yaz-text-muted);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--yaz-space-2);
  }

  .empty-line {
    margin: 0;
    padding: var(--yaz-space-2) var(--yaz-space-3);
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-muted);
  }

  .hint {
    margin: 0;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-warning);
  }

  .quiet-hint {
    color: var(--yaz-text-muted);
  }

  .section {
    margin: 0;
    padding: var(--yaz-space-2) var(--yaz-space-3) var(--yaz-space-1);
    font-size: var(--yaz-font-size-sm);
    font-weight: 600;
    color: var(--yaz-text-secondary);
  }

  .compose {
    display: flex;
    flex-direction: column;
    gap: var(--yaz-space-2);
    margin: var(--yaz-space-2) var(--yaz-space-3);
    padding: var(--yaz-space-3);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-md);
    background: var(--yaz-bg-secondary);
  }

  .compose h3 {
    margin: 0;
    font-size: var(--yaz-font-size-base);
  }

  .who {
    margin: 0;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-secondary);
  }

  .pick {
    display: flex;
    gap: var(--yaz-space-3);
  }

  .link {
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-accent);
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
  }

  .choices {
    margin: 0;
    padding: 0;
    list-style: none;
    max-block-size: 14rem;
    overflow-y: auto;
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    background: var(--yaz-bg-primary);
  }

  .choices label {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    padding: 0.125rem var(--yaz-space-2);
    font-size: var(--yaz-font-size-sm);
    cursor: pointer;
  }

  textarea {
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    padding: var(--yaz-space-1) var(--yaz-space-2);
    resize: vertical;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--yaz-space-2);
  }

  .changes,
  .commits {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .change {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    padding-inline-end: var(--yaz-space-3);
  }

  .change.open {
    background: var(--yaz-bg-hover);
  }

  .change .row {
    flex: 1;
    min-inline-size: 0;
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    text-align: start;
    background: none;
    border: none;
    padding: 0.125rem var(--yaz-space-3);
    cursor: pointer;
  }

  .change .row:hover {
    background: var(--yaz-bg-hover);
  }

  .path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mark {
    flex: none;
    inline-size: 1.1em;
    font-family: var(--yaz-font-mono);
    font-weight: 600;
    text-align: center;
  }

  .mark.added {
    color: var(--yaz-success);
  }

  .mark.modified,
  .mark.other {
    color: var(--yaz-warning);
  }

  .mark.deleted {
    color: var(--yaz-error);
  }

  .diff {
    margin: 0 var(--yaz-space-3) var(--yaz-space-2);
    padding: var(--yaz-space-1) 0;
    max-block-size: 24rem;
    overflow: auto;
    font-family: var(--yaz-font-mono);
    font-size: var(--yaz-font-size-sm);
    line-height: 1.4;
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    background: var(--yaz-bg-secondary);
  }

  .diff span {
    display: block;
    padding-inline: var(--yaz-space-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .diff .added {
    background: color-mix(in srgb, var(--yaz-success) 16%, transparent);
  }

  .diff .removed {
    background: color-mix(in srgb, var(--yaz-error) 16%, transparent);
  }

  .diff .hunk {
    color: var(--yaz-info);
  }

  .diff .header {
    color: var(--yaz-text-muted);
  }

  .commit {
    padding: var(--yaz-space-2) var(--yaz-space-3);
    border-block-end: 1px solid var(--yaz-border);
  }

  /* The version the project is currently at. */
  .commit.current {
    border-inline-start: 2px solid var(--yaz-accent);
  }

  .line {
    display: flex;
    align-items: baseline;
    gap: var(--yaz-space-3);
  }

  .summary {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .restore {
    margin-inline-start: auto;
    flex: none;
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-secondary);
    background: none;
    border: 1px solid transparent;
    border-radius: var(--yaz-radius-sm);
    padding: 0 var(--yaz-space-2);
    cursor: pointer;
  }

  .restore:hover:not(:disabled) {
    border-color: var(--yaz-border);
    color: var(--yaz-text-primary);
  }

  .meta {
    display: flex;
    gap: var(--yaz-space-3);
    margin-block-start: 0.125rem;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-muted);
  }

  code {
    font-family: var(--yaz-font-mono);
  }
</style>
