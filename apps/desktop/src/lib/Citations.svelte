<!--
  Every work the document cites, and whether it will resolve.

  # Why this is core and not the Zotero plugin's

  A `.bib` is a `.bib` whoever wrote it. Zotero fills one today; a Citavi or
  Mendeley plugin would fill the same one tomorrow, and a JabRef user fills it
  by hand. The tab that shows what the document cites belongs to the document,
  so it belongs here — and a reference manager's plugin adds *sources*, not a
  second opinion about what a citation is (ADR-0005).

  # Works, not commands

  A source cited eleven times is one row. Eleven would bury the one cited once
  that does not resolve, which is the row that actually needs attention — and
  the whole reason to look at this list before compiling.
-->
<script lang="ts">
  import { t } from "./i18n";
  import type { CitedWork } from "./editor/bibliography";
  import type { Detail } from "@yaz/api";
  import Details from "./Details.svelte";

  interface Props {
    /** The works, unresolved first. */
    works: CitedWork[];
    /** Which file this is, shown when there is nothing to list. */
    file: string | null;
    /** Whether a bibliography is loaded at all. */
    hasBibliography: boolean;
    /** Go to a use of this work in the source. */
    onnavigate: (at: number) => void;
    /** Explain why a key will not resolve, and offer the fix. */
    onexplain: (key: string) => void;
    /** Describe this work; the answer comes back as `detail`. */
    onselect: (work: CitedWork) => void;
    /** Show this work's item in Zotero; offered where the entry links one. */
    onzotero?: ((key: string) => void) | undefined;
    /** What the last clicked work is, drawn under its row. */
    detail?: Detail | null;
    /**
     * Right-click on a work: what plugins offer to do with it (ADR-0039).
     * The tab draws no menu of its own; the shell does, at the pointer.
     */
    oncontext?: ((key: string, x: number, y: number) => void) | undefined;
  }

  let {
    works,
    file,
    hasBibliography,
    onnavigate,
    onexplain,
    onselect,
    detail = null,
    onzotero,
    oncontext,
  }: Props = $props();

  /** The row whose description is open. Clicking it again closes it. */
  let open = $state<string | null>(null);

  const unresolved = $derived(works.filter((work) => work.entry === null));

  /**
   * Which use of each work was last visited.
   *
   * So clicking a work repeatedly walks through its citations rather than
   * returning to the first one every time — a source cited eleven times is
   * eleven places in the document, and going to the first of them ten times
   * over is not a way of finding the other ten.
   *
   * Keyed by citation key rather than by row index, so it survives the list
   * being rebuilt as the author types.
   */
  let visited = $state<Record<string, number>>({});

  /** Go to the next use of a work, rounding to the first after the last. */
  function step(work: CitedWork) {
    const next = ((visited[work.key] ?? -1) + 1) % work.at.length;
    visited = { ...visited, [work.key]: next };
    onnavigate(work.at[next] ?? 0);
  }
</script>

<div class="citations">
  {#if !file}
    <p class="empty">{t("workspace-no-file-open")}</p>
  {:else if works.length === 0}
    <p class="empty">{t("citations-empty")}</p>
  {:else}
    {#if unresolved.length > 0}
      <!-- Said once at the top rather than repeated per row: the count is the
           thing worth knowing before a compile. -->
      <p class="warning">
        {t("citations-unresolved", { count: unresolved.length })}
      </p>
    {/if}
    {#if !hasBibliography}
      <p class="warning">{t("citations-no-bibliography")}</p>
    {/if}

    <ul>
      {#each works as work (work.key)}
        <li class:unresolved={work.entry === null}>
          <button
            type="button"
            class="work"
            oncontextmenu={(event) => {
              if (!oncontext) return;
              event.preventDefault();
              oncontext(work.key, event.clientX, event.clientY);
            }}
            onclick={() => {
              // Described whether or not the click also goes somewhere.
              onselect(work);
              open = work.key;
              if (work.entry === null) onexplain(work.key);
              else step(work);
            }}
          >
            <span class="label">{work.entry?.label ?? work.key}</span>
            <span class="detail">
              {work.entry?.detail ?? t("citations-not-in-bibliography")}
            </span>
          </button>

          <!-- How many times, where it is more than once. A source cited
               eleven times is a different kind of thing from one cited once,
               and the count is how a reader tells at a glance. -->
          {#if work.at.length > 1}
            <span
              class="count"
              title={t("citations-uses", { count: work.at.length })}
            >
              <!-- Which of them the last click went to, once there has been
                   one: a counter that only ever showed the total would not say
                   whether clicking again does anything. -->
              {visited[work.key] === undefined
                ? work.at.length
                : `${(visited[work.key] ?? 0) + 1}/${work.at.length}`}
            </span>
          {/if}
          <!-- Every source, not only one whose entry carries a Zotero link:
               without the link the library is asked for the key. -->
          {#if onzotero}
            <button
              type="button"
              class="zotero"
              class:unlinked={!work.entry?.linked}
              title={t("citations-show-in-zotero")}
              aria-label={t("citations-show-in-zotero")}
              onclick={() => onzotero(work.key)}>Z</button
            >
          {/if}
          {#if open === work.key && detail}
            <div class="about">
              <Details {detail} inline />
              {#if onzotero}
                <button type="button" class="go" onclick={() => onzotero(work.key)}>
                  {t("citations-show-in-zotero")}
                </button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .zotero {
    flex: none;
    inline-size: 1.4em;
    block-size: 1.4em;
    padding: 0;
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    font-weight: 700;
    color: var(--yaz-accent);
    background: none;
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  .zotero.unlinked {
    color: var(--yaz-text-muted);
  }

  .go {
    margin: 0 var(--yaz-space-4) var(--yaz-space-3);
    padding: var(--yaz-space-1) var(--yaz-space-3);
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-accent);
    background: none;
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  .go:hover {
    background: var(--yaz-bg-hover);
  }

  .about {
    flex-basis: 100%;
    min-inline-size: 0;
  }

  .citations {
    block-size: 100%;
    overflow-y: auto;
    background: var(--yaz-bg-primary);
  }

  .empty,
  .warning {
    padding: var(--yaz-space-3) var(--yaz-space-4);
    margin: 0;
    color: var(--yaz-text-muted);
    font-size: 0.9em;
  }

  .warning {
    color: var(--yaz-text-secondary);
    background: var(--yaz-bg-secondary);
    border-block-end: 1px solid var(--yaz-border);
  }

  ul {
    margin: 0;
    padding: var(--yaz-space-2) 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--yaz-space-2);
    padding-inline-end: var(--yaz-space-3);
    border-inline-start: 2px solid transparent;
  }

  /* The rows that will not compile, marked the same way the citation itself is
     marked in the text — so the tab and the document agree. */
  li.unresolved {
    border-inline-start-color: var(--yaz-error);
  }

  .work {
    flex: 1;
    min-inline-size: 0;
    text-align: start;
    font: inherit;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding-block: var(--yaz-space-2);
    padding-inline: var(--yaz-space-3);
    background: none;
    border: none;
    color: var(--yaz-text-primary);
    cursor: pointer;
  }

  .work:hover {
    background: var(--yaz-bg-hover);
  }

  .label {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .detail {
    font-size: 0.9em;
    color: var(--yaz-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    font-size: 0.8em;
    font-variant-numeric: tabular-nums;
    color: var(--yaz-text-muted);
    background: var(--yaz-bg-secondary);
    border-radius: var(--yaz-radius-sm);
    padding: 0.05rem 0.4rem;
  }
</style>
