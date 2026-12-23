<!--
  The agent's half of the Review tab (ADR-0042): notes written for the agent,
  how they are delivered, the agent's suggestions to accept or reject, and the
  AI sentences of the text, shown or hidden as in the AI writing tab.
-->
<script lang="ts">
  import { t } from "./i18n";
  import type { ReviewItem, ReviewRow } from "./editor/review";
  import type { AgentNote, AgentNotes, Delivery } from "./ipc";
  import type { AiMark } from "./agent/notes";

  interface Props {
    notes: AgentNotes | null;
    /** Whether an agent is connected (the MCP server runs). */
    connected: boolean;
    /** Whether its channel is listening, so "directly" really is direct. */
    listening: boolean;
    writeAllowed: boolean;
    /** The agent's suggestions in the buffer. */
    rows: ReviewRow[];
    /** The AI sentences in the buffer. */
    marks: AiMark[];
    ondelivery: (delivery: Delivery) => void;
    onsend: () => void;
    onnew: () => void;
    ongonote: (note: AgentNote) => void;
    ondone: (note: AgentNote, done: boolean) => void;
    onremove: (note: AgentNote) => void;
    onaccept: (item: ReviewItem) => void;
    onreject: (item: ReviewItem) => void;
    onall: (accept: boolean) => void;
    ongo: (offset: number) => void;
    onconnect: () => void;
  }

  let {
    notes,
    connected,
    listening,
    writeAllowed,
    rows,
    marks,
    ondelivery,
    onsend,
    onnew,
    ongonote,
    ondone,
    onremove,
    onaccept,
    onreject,
    onall,
    ongo,
    onconnect,
  }: Props = $props();

  /** What is shown, as the AI writing tab's filters and the View switches. */
  let showNotes = $state(true);
  let showDone = $state(false);
  let showSuggestions = $state(true);
  let showOpenAi = $state(true);
  let showProofed = $state(false);

  const all = $derived(notes?.notes ?? []);
  const waiting = $derived(all.filter((note) => note.status === "waiting").length);
  const shownNotes = $derived(
    all.filter((note) => showDone || note.status !== "done").slice().reverse(),
  );
  const shownMarks = $derived(
    marks.filter((mark) => (mark.kind === "ai" ? showOpenAi : showProofed)),
  );
  const openAi = $derived(marks.filter((mark) => mark.kind === "ai").length);

  function short(text: string, length = 140): string {
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > length ? `${flat.slice(0, length)}…` : flat;
  }
</script>

<div class="agent">
  <div class="head">
    <span class="title">{t("agent-review-delivery")}</span>
    <div class="switch" role="radiogroup" aria-label={t("agent-review-delivery")}>
      <button
        type="button"
        role="radio"
        aria-checked={notes?.delivery === "direct"}
        class:on={notes?.delivery === "direct"}
        onclick={() => ondelivery("direct")}>{t("agent-review-direct")}</button
      >
      <button
        type="button"
        role="radio"
        aria-checked={notes?.delivery !== "direct"}
        class:on={notes?.delivery !== "direct"}
        onclick={() => ondelivery("collected")}>{t("agent-review-collected")}</button
      >
    </div>
    {#if notes?.delivery !== "direct"}
      <button type="button" class="yes" disabled={waiting === 0} onclick={onsend}>
        {t("agent-review-send", { count: waiting })}
      </button>
    {/if}
    <button type="button" onclick={onnew}>{t("agent-review-new")}</button>
  </div>

  <p class="state">
    {#if !connected}
      {t("agent-review-not-connected")}
      <button type="button" class="link" onclick={onconnect}>{t("connections-ai-connect")}</button>
    {:else if listening}
      {t("agent-review-listening")}
    {:else}
      {t("agent-review-not-listening")}
    {/if}
    {#if connected && !writeAllowed}
      <br />{t("agent-review-no-writing")}
    {/if}
  </p>

  <div class="filters">
    <label><input type="checkbox" bind:checked={showNotes} /> {t("agent-review-show-notes")}</label>
    <label><input type="checkbox" bind:checked={showDone} /> {t("agent-review-show-done")}</label>
    <label
      ><input type="checkbox" bind:checked={showSuggestions} />
      {t("agent-review-show-suggestions", { count: rows.length })}</label
    >
    <label
      ><input type="checkbox" bind:checked={showOpenAi} />
      {t("agent-review-show-ai", { count: openAi })}</label
    >
    <label
      ><input type="checkbox" bind:checked={showProofed} />
      {t("agent-review-show-proofed", { count: marks.length - openAi })}</label
    >
  </div>

  {#if showNotes}
    <h3>{t("agent-review-notes")}</h3>
    {#if shownNotes.length === 0}
      <p class="empty">{t("agent-review-no-notes")}</p>
    {:else}
      <ul>
        {#each shownNotes as note (note.id)}
          <li class="note {note.status}">
            <button type="button" class="body" onclick={() => ongonote(note)}>
              <span class="meta">
                <span class="status">{t(`agent-note-${note.status}`)}</span>
                <span class="where"
                  >{note.file
                    ? note.line
                      ? `${note.file}:${note.line}`
                      : note.file
                    : t("agent-note-whole-paper")}</span
                >
              </span>
              {#if note.quote}<span class="quote">«{short(note.quote, 100)}»</span>{/if}
              <span class="wish">{note.text}</span>
              {#if note.answer}<span class="answer"
                  ><b>{t("agent-note-answer")}:</b> {note.answer}</span
                >{/if}
            </button>
            <div class="actions">
              {#if note.status === "done"}
                <button type="button" onclick={() => ondone(note, false)}>{t("agent-note-reopen")}</button>
              {:else}
                <button type="button" onclick={() => ondone(note, true)}>{t("agent-note-finish")}</button>
              {/if}
              <button type="button" onclick={() => onremove(note)}>{t("agent-note-remove")}</button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if showSuggestions}
    <div class="section">
      <h3>{t("agent-review-suggestions")}</h3>
      {#if rows.length > 0}
        <button type="button" class="yes" onclick={() => onall(true)}>{t("review-accept-all")}</button>
        <button type="button" onclick={() => onall(false)}>{t("review-reject-all")}</button>
      {/if}
    </div>
    {#if rows.length === 0}
      <p class="empty">{t("agent-review-no-suggestions")}</p>
    {:else}
      <ul>
        {#each rows as row (row.item.from + row.item.kind)}
          <li class="suggestion">
            <button type="button" class="body" onclick={() => ongo(row.item.argFrom)}>
              <span class="meta"><span class="kind">{t(`review-kind-${row.item.kind}`)}</span></span>
              {#if row.item.kind === "replaced"}
                <span class="old">{short(row.old ?? "")}</span>
                <span class="new">{short(row.text)}</span>
              {:else if row.item.kind === "deleted"}
                <span class="old">{short(row.text)}</span>
              {:else}
                <span class="new">{short(row.text)}</span>
              {/if}
            </button>
            <div class="actions">
              <button type="button" class="yes" onclick={() => onaccept(row.item)}>{t("review-accept")}</button>
              <button type="button" onclick={() => onreject(row.item)}>{t("review-reject")}</button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if shownMarks.length > 0}
    <h3>{t("agent-review-ai")}</h3>
    <ul>
      {#each shownMarks as mark (mark.from)}
        <li class="mark {mark.kind}">
          <button type="button" class="body" onclick={() => ongo(mark.from)}>
            <span class="meta"><span class="kind">{t(`ai-status-${mark.kind === "ai" ? "open" : "proofed"}`)}</span></span>
            <span>{short(mark.body)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .agent {
    display: flex;
    flex-direction: column;
  }

  .head,
  .filters,
  .section {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--yaz-space-2);
    padding: var(--yaz-space-2) var(--yaz-space-3);
    border-block-end: 1px solid var(--yaz-border);
  }

  .title {
    font-weight: 600;
  }

  .switch {
    display: inline-flex;
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    overflow: hidden;
    margin-inline-end: auto;
  }

  .switch button {
    border: none;
    background: none;
    padding: 2px var(--yaz-space-2);
    color: var(--yaz-text-primary);
  }

  .switch button.on {
    background: var(--yaz-accent);
    color: var(--yaz-text-on-accent);
  }

  .filters {
    font-size: 0.85em;
    color: var(--yaz-text-secondary);
  }

  .filters label {
    display: inline-flex;
    gap: 4px;
    align-items: center;
  }

  .state {
    margin: 0;
    padding: var(--yaz-space-2) var(--yaz-space-3);
    font-size: 0.85em;
    color: var(--yaz-text-muted);
    border-block-end: 1px solid var(--yaz-border);
  }

  .link {
    background: none;
    border: none;
    padding: 0;
    color: var(--yaz-accent);
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
  }

  h3 {
    margin: 0;
    padding: var(--yaz-space-2) var(--yaz-space-3) 0;
    font-size: 0.8em;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--yaz-text-muted);
  }

  .section h3 {
    padding: 0;
    margin-inline-end: auto;
  }

  .section {
    border-block-end: none;
  }

  .empty {
    padding: var(--yaz-space-2) var(--yaz-space-3);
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
    border-inline-start: 3px solid var(--yaz-accent);
    padding: var(--yaz-space-2) var(--yaz-space-3);
  }

  li.done {
    opacity: 0.6;
  }

  li.mark.ai {
    border-inline-start-color: var(--yaz-warning, var(--yaz-accent));
  }

  li.mark.proofed {
    border-inline-start-color: var(--yaz-success, var(--yaz-accent));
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
    color: var(--yaz-text-muted);
  }

  .status {
    font-weight: 600;
    color: var(--yaz-accent);
  }

  .quote {
    font-style: italic;
    color: var(--yaz-text-muted);
  }

  .wish {
    white-space: pre-wrap;
  }

  .answer {
    white-space: pre-wrap;
    font-size: 0.9em;
    color: var(--yaz-text-secondary);
  }

  .old {
    text-decoration: line-through;
    color: var(--yaz-text-muted);
  }

  .new {
    text-decoration: underline;
    text-decoration-color: var(--yaz-accent);
  }

  .actions {
    display: flex;
    gap: var(--yaz-space-2);
    margin-block-start: var(--yaz-space-1);
  }

  button {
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
