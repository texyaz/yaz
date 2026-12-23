<!--
  The document's headings, as a workspace tab.

  Derived from the buffer rather than kept alongside it: there is one document
  (ADR-0004), so an outline that could disagree with the source would be a second
  model of the same thing.

  Clicking a heading moves the editor there. The outline is for navigating a long
  document, which is the only thing it is for — it does not rename, reorder or
  renumber anything, because each of those is a text edit the author can make
  where the text is.
-->
<script lang="ts">
  import { t } from "./i18n";
  import { headings, plainText, type Heading } from "./editor/structure";
  import { sectionNumbers } from "./editor/semantics";

  interface Props {
    /** The buffer contents. */
    doc: string;
    /**
     * The document's other files, in the order LaTeX reads them, with the
     * open one among them.
     *
     * A paper kept as one file per section has a `main.tex` of nothing but
     * `\input` lines, and an outline of the open file alone then says the
     * paper has no headings. The outline is the document's, so it reads the
     * document. Left out when the buffer already is the whole document.
     */
    files?: { path: string; text: string }[] | undefined;
    /** Which file this is, shown when there is nothing to outline. */
    file: string | null;
    /** Caret position, used to mark where the reader is. */
    cursor: number;
    /** Go to a heading; `inFile` is set when it is not in the open file. */
    onnavigate: (heading: Heading, inFile?: string) => void;
  }

  let { doc, file, cursor, files, onnavigate }: Props = $props();

  /** A heading, where it really is, and where it stands in the whole. */
  interface Placed {
    /** The heading as numbered: its offsets count through every file. */
    heading: Heading;
    /** The same heading with offsets in its own file. */
    own: Heading;
    /** Its file, or `null` for the open buffer. */
    file: string | null;
  }

  const placed = $derived.by((): Placed[] => {
    const parts =
      files && files.some((each) => each.path === file)
        ? files.map((each) =>
            each.path === file
              ? { file: null, text: doc }
              : { file: each.path as string | null, text: each.text },
          )
        : [{ file: null as string | null, text: doc }];
    const out: Placed[] = [];
    let base = 0;
    for (const part of parts) {
      for (const own of headings(part.text)) {
        out.push({
          own,
          file: part.file,
          heading: {
            ...own,
            from: own.from + base,
            to: own.to + base,
            titleFrom: own.titleFrom + base,
            titleTo: own.titleTo + base,
          },
        });
      }
      base += part.text.length + 1;
    }
    return out;
  });

  const found = $derived(placed.map((each) => each.heading));

  /**
   * The number LaTeX would print in front of each heading.
   *
   * Here because this is the document's contents list now: the preview draws a
   * card where `	ableofcontents` stands rather than trying to paginate one,
   * and the card opens this. A contents list without numbers is a list of
   * titles, which is not what a reader is looking at the front of a thesis for.
   *
   * No page numbers, and there will not be any: a page number comes from
   * typesetting, and a wrong one in the one place a reader trusts numbers is
   * worse than none.
   */
  const numbers = $derived(sectionNumbers(found));

  /**
   * The heading the caret is inside: the last one that starts before it.
   *
   * A section owns everything until the next heading, whatever its level, so
   * this is a scan rather than a tree walk.
   */
  const current = $derived.by(() => {
    let index = -1;
    placed.forEach((each, at) => {
      if (each.file === null && each.own.from <= cursor) index = at;
    });
    return index;
  });
</script>

<div class="outline">
  {#if !file}
    <p class="empty">{t("workspace-no-file-open")}</p>
  {:else if found.length === 0}
    <p class="empty">{t("outline-empty")}</p>
  {:else}
    <ul>
      {#each found as heading, index (heading.from)}
        <li>
          <button
            type="button"
            class="heading"
            class:current={index === current}
            style:padding-inline-start="calc(var(--yaz-space-2) + {heading.level} * 0.75rem)"
            onclick={() =>
              onnavigate(placed[index]!.own, placed[index]!.file ?? undefined)}
          >
            <span class="text" class:starred={heading.starred}>
              {#if numbers.get(heading.from)}<span class="number"
                  >{numbers.get(heading.from)}</span
                >{/if}{plainText(heading.title) || t("outline-untitled")}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .outline {
    block-size: 100%;
    overflow-y: auto;
    background: var(--yaz-bg-primary);
  }

  .empty {
    padding: var(--yaz-space-4);
    margin: 0;
    color: var(--yaz-text-muted);
  }

  ul {
    margin: 0;
    padding: var(--yaz-space-2) 0;
    list-style: none;
  }

  .heading {
    inline-size: 100%;
    text-align: start;
    font: inherit;
    color: var(--yaz-text-secondary);
    background: none;
    border: none;
    border-inline-start: 2px solid transparent;
    padding-block: var(--yaz-space-1);
    padding-inline-end: var(--yaz-space-3);
    cursor: pointer;
  }

  .heading:hover {
    background: var(--yaz-bg-hover);
    color: var(--yaz-text-primary);
  }

  /* Where the caret is, so a long document says where you are in it. */
  .heading.current {
    border-inline-start-color: var(--yaz-accent);
    color: var(--yaz-text-primary);
  }

  .text {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Unnumbered sections read differently in the document, so they do here. */
  .starred {
    font-style: italic;
  }

  /*
   * The section number, set apart from the title.
   *
   * Tabular figures so that "9.1" and "10.1" occupy the same width and the
   * titles beside them line up, which is the whole reason a printed contents
   * list is legible at a glance.
   */
  .number {
    color: var(--yaz-text-muted);
    font-variant-numeric: tabular-nums;
    margin-inline-end: 0.6em;
  }
</style>
