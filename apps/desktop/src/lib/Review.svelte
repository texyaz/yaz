<!--
  Every suggestion and comment in the document, to go through one by one
  (ADR-0040).

  The marks are in the source; this tab only reads them and turns a press into
  the edit that accepts, rejects or resolves one. Anyone may do that to
  anyone's suggestion: a review is a conversation between authors, not a
  permission system.
-->
<script lang="ts">
  import { t } from "./i18n";
  import type { Snippet } from "svelte";
  import type { ReviewItem, ReviewRow, ReviewThread } from "./editor/review";

  interface Props {
    rows: ReviewRow[];
    /** Author id → name, from the preamble. */
    names: Map<string, string>;
    /** Author id → the CSS variable of its colour. */
    colours: Map<string, string>;
    suggesting: boolean;
    canReview: boolean;
    ontogglesuggest: () => void;
    oncomment: () => void;
    onaccept: (item: ReviewItem) => void;
    onreject: (item: ReviewItem) => void;
    onresolve: (thread: ReviewThread) => void;
    onreply: (thread: ReviewThread) => void;
    onall: (accept: boolean) => void;
    ongo: (item: ReviewItem) => void;
    /**
     * The agent's half (ADR-0042), once an agent is connected or notes exist.
     * Without it the tab is the colleagues' review alone.
     */
    agent?: Snippet | undefined;
    /** Which half is showing. */
    section?: "colleagues" | "agent";
    onsection?: (section: "colleagues" | "agent") => void;
    /** The row to point at, by where its mark starts: a click in the PDF led here. */
    focus?: number | null;
  }

  let {
    rows,
    names,
    colours,
    suggesting,
    canReview,
    ontogglesuggest,
    oncomment,
    onaccept,
    onreject,
    onresolve,
    onreply,
    onall,
    ongo,
    agent,
    section = "colleagues",
    onsection,
    focus = null,
  }: Props = $props();

  let list = $state<HTMLUListElement | null>(null);

  $effect(() => {
    if (focus === null || !list) return;
    // A row hidden by the filter is shown again: it was asked for.
    if (!shown.some((row) => row.item.from === focus)) filter = "all";
    queueMicrotask(() =>
      list?.querySelector(".focus")?.scrollIntoView({ block: "nearest" }),
    );
  });

  let filter = $state<"all" | "changes" | "comments">("all");

  const shown = $derived(
    rows.filter((row) =>
      filter === "all"
        ? true
        : filter === "changes"
          ? row.thread === null
          : row.thread !== null,
    ),
  );
  const changes = $derived(rows.filter((row) => row.thread === null).length);
  const comments = $derived(rows.length - changes);

  function who(id: string | null): string {
    if (!id) return t("review-anonymous");
    return names.get(id) ?? id;
  }

  function colour(id: string | null): string {
    return `var(${colours.get(id ?? "") ?? "--yaz-presence-1"})`;
  }

  function short(text: string): string {
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > 140 ? `${flat.slice(0, 140)}…` : flat;
  }
</script>

<div class="review">
  {#if agent}
    <div class="sections" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={section === "colleagues"}
        class:on={section === "colleagues"}
        onclick={() => onsection?.("colleagues")}>{t("review-section-colleagues")}</button
      >
      <button
        type="button"
        role="tab"
        aria-selected={section === "agent"}
        class:on={section === "agent"}
        onclick={() => onsection?.("agent")}>{t("review-section-agent")}</button
      >
    </div>
  {/if}
  {#if agent && section === "agent"}
    {@render agent()}
  {:else}
  <div class="head">
    <label class="toggle">
      <input
        type="checkbox"
        checked={suggesting}
        disabled={!canReview}
        onchange={ontogglesuggest}
      />
      {t("review-suggesting")}
    </label>
    <button type="button" disabled={!canReview} onclick={oncomment}>
      {t("review-add-comment")}
    </button>
  </div>

  {#if !canReview}
    <p class="empty">{t("review-not-latex")}</p>
  {:else if rows.length === 0}
    <p class="empty">{t("review-empty")}</p>
  {:else}
    <div class="bar">
      <select bind:value={filter} aria-label={t("review-filter")}>
        <option value="all">{t("review-filter-all", { count: rows.length })}</option>
        <option value="changes">{t("review-filter-changes", { count: changes })}</option>
        <option value="comments">{t("review-filter-comments", { count: comments })}</option>
      </select>
      {#if changes > 0}
        <button type="button" class="quiet" onclick={() => onall(true)}>
          {t("review-accept-all")}
        </button>
        <button type="button" class="quiet" onclick={() => onall(false)}>
          {t("review-reject-all")}
        </button>
      {/if}
    </div>

    <ul bind:this={list}>
      {#each shown as row (row.item.from + row.item.kind)}
        <li
          style="--colour: {colour(row.item.author)}"
          class:focus={row.item.from === focus}
        >
          <button type="button" class="body" onclick={() => ongo(row.item)}>
            <span class="meta">
              <span class="who">{who(row.item.author)}</span>
              <span class="kind">{t(`review-kind-${row.item.kind}`)}</span>
              {#if row.item.date}<span class="kind">{row.item.date}</span>{/if}
            </span>
            {#if row.item.kind === "replaced"}
              <span class="old">{short(row.old ?? "")}</span>
              <span class="new">{short(row.text)}</span>
            {:else if row.item.kind === "deleted"}
              <span class="old">{short(row.text)}</span>
            {:else if row.item.kind === "added"}
              <span class="new">{short(row.text)}</span>
            {:else if row.item.kind === "highlight"}
              <span class="quote">{short(row.text)}</span>
            {/if}
            {#if row.thread}
              {#each [row.thread.root, ...row.thread.replies] as entry (entry.from)}
                <span class="note">
                  {#if entry !== row.thread.root}<b>{who(entry.author)}:</b>{/if}
                  {entry.note}
                </span>
              {/each}
            {/if}
          </button>
          <div class="actions">
            {#if row.thread}
              <button type="button" onclick={() => onreply(row.thread!)}>
                {t("review-reply")}
              </button>
              <button type="button" class="yes" onclick={() => onresolve(row.thread!)}>
                {t("review-resolve")}
              </button>
            {:else}
              <button type="button" class="yes" onclick={() => onaccept(row.item)}>
                {t("review-accept")}
              </button>
              <button type="button" onclick={() => onreject(row.item)}>
                {t("review-reject")}
              </button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {/if}
</div>

<style>
  .sections {
    display: flex;
    border-block-end: 1px solid var(--yaz-border);
  }

  .sections button {
    flex: 1;
    font: inherit;
    font-weight: 600;
    padding: var(--yaz-space-2);
    background: none;
    border: none;
    border-block-end: 2px solid transparent;
    color: var(--yaz-text-secondary);
    cursor: pointer;
  }

  .sections button.on {
    color: var(--yaz-text-primary);
    border-block-end-color: var(--yaz-accent);
  }

  .review {
    block-size: 100%;
    overflow-y: auto;
    background: var(--yaz-bg-primary);
    display: flex;
    flex-direction: column;
  }

  .head,
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--yaz-space-2);
    padding: var(--yaz-space-2) var(--yaz-space-3);
    border-block-end: 1px solid var(--yaz-border);
  }

  .toggle {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-1);
    margin-inline-end: auto;
    font-weight: 600;
  }

  .empty {
    padding: var(--yaz-space-4);
    margin: 0;
    color: var(--yaz-text-muted);
    font-size: 0.9em;
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  li {
    border-block-end: 1px solid var(--yaz-border);
    border-inline-start: 3px solid var(--colour);
    padding: var(--yaz-space-2) var(--yaz-space-3);
  }

  li.focus {
    background: var(--yaz-bg-hover);
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--yaz-space-1);
    inline-size: 100%;
    text-align: start;
    background: none;
    border: none;
    padding: 0;
    color: var(--yaz-text-primary);
    font: inherit;
    cursor: pointer;
  }

  .body:hover {
    background: var(--yaz-bg-hover);
  }

  .meta {
    display: flex;
    gap: var(--yaz-space-2);
    font-size: 0.85em;
  }

  .who {
    font-weight: 600;
    color: var(--colour);
  }

  .kind {
    color: var(--yaz-text-muted);
  }

  .old {
    text-decoration: line-through;
    color: var(--yaz-text-muted);
  }

  .new {
    text-decoration: underline;
    text-decoration-color: var(--colour);
  }

  .quote {
    font-style: italic;
    color: var(--yaz-text-muted);
  }

  .note {
    white-space: pre-wrap;
  }

  .actions {
    display: flex;
    gap: var(--yaz-space-2);
    margin-block-start: var(--yaz-space-1);
  }

  .actions button,
  .head button,
  .bar button {
    font: inherit;
    font-size: 0.85em;
    cursor: pointer;
  }

  .yes {
    background: var(--yaz-accent);
    color: var(--yaz-text-on-accent);
    border: none;
    border-radius: var(--yaz-radius-sm);
    padding-inline: var(--yaz-space-2);
  }
</style>
