<!--
  @component
  What "Check paper" found: the venue's formalities, and the paper against
  each author's style, one list per author.

  A panel beside the text, not a report to read elsewhere: every hit is a
  place in the paper, and clicking it goes there. Held in memory only; the
  styles it was measured against are their authors' (see lib/connect/check).
-->
<script lang="ts">
  import { t } from "./i18n";
  import type { Author, FormalitiesCheck, Hit, StyleResult } from "./connect/check";

  /** One check: not run, running, its answer, or why there is none. */
  export interface Run<T> {
    state: "idle" | "running" | "done" | "failed";
    result: T | null;
    failure: string | null;
  }

  interface Props {
    /** The venue's formalities; absent where that service is switched off. */
    formal: Run<FormalitiesCheck> | null;
    /** The style check; absent where that service is switched off. */
    style: Run<StyleResult[]> | null;
    /** Whose style can be checked against. */
    authors: Author[];
    /** `own`, `all`, or one author's login. */
    against: string;
    onagainst: (value: string) => void;
    onformal: () => void;
    onstyle: () => void;
    ongo: (hit: Hit) => void;
    onclose: () => void;
  }

  let { formal, style, authors, against, onagainst, onformal, onstyle, ongo, onclose }: Props =
    $props();

  /** A counted figure's name: ours where we have one, the answer's key otherwise. */
  function label(key: string): string {
    const named = t(`check-count-${key}`);
    return named === `check-count-${key}` ? key : named;
  }
</script>

{#snippet hits(list: Hit[])}
  <ul>
    {#each list as hit, index (index)}
      <li>
        <button type="button" class="hit {hit.severity}" disabled={!hit.file} onclick={() => ongo(hit)}>
          <span class="message">{hit.message}</span>
          {#if hit.quote && !hit.message.includes(hit.quote)}
            <span class="quote">{hit.quote}</span>
          {/if}
          {#if hit.file}
            <span class="where">{hit.file}{hit.line ? `:${hit.line}` : ""}</span>
          {/if}
        </button>
      </li>
    {/each}
  </ul>
{/snippet}

<aside class="check" aria-label={t("check-title")}>
  <header>
    <strong>{t("check-title")}</strong>
    <span class="spacer"></span>
    <button type="button" aria-label={t("window-close")} title={t("window-close")} onclick={onclose}>✕</button>
  </header>

  <div class="body">
    {#if formal}
      <section>
        <div class="head">
          <h3>
            {formal.result?.venue
              ? t("check-formalities-of", { venue: formal.result.venue })
              : t("check-formalities")}
          </h3>
          <button type="button" disabled={formal.state === "running"} onclick={onformal}>
            {t(formal.state === "idle" ? "check-start" : "check-again")}
          </button>
        </div>
        {#if formal.state === "running"}
          <p class="note">{t("check-running")}</p>
        {:else if formal.state === "failed"}
          <p class="note">{t("check-failed", { reason: formal.failure ?? "" })}</p>
        {:else if formal.result}
          {#if !formal.result.venue}
            <p class="note">{t("check-no-venue")}</p>
          {/if}
          <p class="summary">
            {#each formal.result.counts as count (count.key)}
              <span class="count">{label(count.key)}: {count.value}</span>
            {/each}
          </p>
          {#if formal.result.hits.length === 0}
            <p class="note">{t("check-formalities-none")}</p>
          {:else}
            {@render hits(formal.result.hits)}
          {/if}
        {/if}
      </section>
    {/if}

    {#if style}
      <section>
        <div class="head">
          <h3>{t("check-style")}</h3>
          <select
            aria-label={t("check-against")}
            value={against}
            onchange={(event) => onagainst(event.currentTarget.value)}
          >
            <option value="own">{t("check-against-own")}</option>
            {#each authors.filter((author) => !author.own) as author (author.login)}
              <option value={author.login}>{author.name}</option>
            {/each}
            {#if authors.some((author) => !author.own)}
              <option value="all">{t("check-against-all")}</option>
            {/if}
          </select>
          <button type="button" disabled={style.state === "running"} onclick={onstyle}>
            {t(style.state === "idle" ? "check-start" : "check-again")}
          </button>
        </div>
        {#if style.state === "running"}
          <p class="note">{t("check-running")}</p>
        {:else if style.state === "failed"}
          <p class="note">{t("check-failed", { reason: style.failure ?? "" })}</p>
        {:else if style.result}
          {#each style.result as result (result.login)}
            <h4>{t("check-style-of", { name: result.name })}</h4>
            {#if result.missing}
              <p class="note">{t("check-style-missing")}</p>
            {:else}
              {#if result.figures.some((figure) => figure.verdict && figure.verdict !== "ok")}
                <table>
                  <tbody>
                    {#each result.figures.filter((figure) => figure.verdict && figure.verdict !== "ok") as figure (figure.key)}
                      <tr>
                        <td>{figure.key}</td>
                        <td class="number">{figure.draft ?? ""}</td>
                        <td class="number muted">{figure.reference ?? ""}</td>
                        <td>{t(figure.verdict === "high" ? "check-high" : "check-low")}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              {/if}
              {#if result.hits.length === 0}
                <p class="note">{t("check-style-none")}</p>
              {:else}
                {@render hits(result.hits)}
              {/if}
            {/if}
          {/each}
        {/if}
      </section>
    {/if}
  </div>
</aside>

<style>
  .check {
    position: fixed;
    inset-block: 5rem var(--yaz-space-6);
    inset-inline-end: var(--yaz-space-4);
    z-index: 30;
    display: flex;
    flex-direction: column;
    inline-size: min(26rem, 92vw);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-md);
    box-shadow: var(--yaz-shadow-overlay);
    font-size: var(--yaz-font-size-sm);
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    padding: var(--yaz-space-2) var(--yaz-space-3);
    border-block-end: 1px solid var(--yaz-border);
  }

  .spacer {
    flex: 1;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--yaz-space-2);
    margin-block: var(--yaz-space-2) var(--yaz-space-1);
  }

  .head h3 {
    flex: 1;
    margin: 0;
  }

  section + section {
    margin-block-start: var(--yaz-space-3);
    border-block-start: 1px solid var(--yaz-border);
  }

  h4 {
    margin: var(--yaz-space-2) 0 var(--yaz-space-1);
    font-size: var(--yaz-font-size-sm);
    font-weight: 600;
    color: var(--yaz-text-secondary);
  }

  header button,
  .head button,
  .head select {
    font: inherit;
    padding: 2px var(--yaz-space-2);
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-secondary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  .body {
    flex: 1;
    overflow-y: auto;
    padding: var(--yaz-space-2) var(--yaz-space-3);
  }

  h3 {
    margin: var(--yaz-space-3) 0 var(--yaz-space-1);
    font-size: var(--yaz-font-size-sm);
    font-weight: 600;
  }

  .note,
  .summary {
    margin: 0 0 var(--yaz-space-2);
    color: var(--yaz-text-muted);
  }

  .summary {
    color: var(--yaz-text-primary);
  }

  .summary {
    display: flex;
    flex-wrap: wrap;
    gap: 2px var(--yaz-space-3);
  }

  .count {
    color: var(--yaz-text-muted);
    white-space: nowrap;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hit {
    display: flex;
    flex-direction: column;
    gap: 2px;
    inline-size: 100%;
    margin-block-end: var(--yaz-space-1);
    padding: var(--yaz-space-1) var(--yaz-space-2);
    text-align: start;
    font: inherit;
    color: var(--yaz-text-primary);
    background: none;
    border: 0;
    border-inline-start: 3px solid var(--yaz-border);
    cursor: pointer;
  }

  .hit:hover:not(:disabled) {
    background: var(--yaz-bg-hover);
  }

  .hit:disabled {
    cursor: default;
  }

  .hit.error {
    border-inline-start-color: var(--yaz-error);
  }

  .hit.warning {
    border-inline-start-color: var(--yaz-warning);
  }

  .quote {
    font-family: var(--yaz-font-mono);
    overflow-wrap: anywhere;
  }

  .where,
  .muted {
    color: var(--yaz-text-muted);
  }

  table {
    inline-size: 100%;
    margin-block-end: var(--yaz-space-2);
    border-collapse: collapse;
  }

  td {
    padding: 2px var(--yaz-space-1);
  }

  .number {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
</style>
