<!--
  The ribbon.

  # Why the menus moved into it

  A menu bar is a good way to reach a hundred commands and a bad way to reach
  the eight you use constantly. LaTeX already asks a newcomer to learn a
  language; asking them to also learn where in five menus "make this an author"
  lives is the second toll on the same journey. So the commands are laid out
  where they can be seen — grouped, labelled, and with the ones that set
  standardised things given fields rather than syntax.

  # It is a shell region, not a workspace tab

  It appears under View → Tabs alongside the panes, because that is where
  someone looks to get it back, but it is not one: the tab strip stays even
  when the body is collapsed, because View lives in the ribbon and a ribbon
  that could be closed for good would take the way back with it.

  # Horizontal or vertical

  Horizontal by default, as every ribbon is. Vertical for a wide screen, where
  the scarce direction is height and a document is read down the page — the
  same reason the file list is on the side.
-->
<script lang="ts">
  import { t } from "./i18n";
  import { ICONS } from "./icons";
  import type { IconName } from "./icons";
  import type { MenuItem } from "./MenuBar.svelte";
  import type { DateChoice } from "./editor/documentDate";

  /** One control in a group. */
  export type RibbonControl =
    | {
        kind: "action";
        labelKey: string;
        icon?: IconName | undefined;
        disabled?: boolean | undefined;
        checked?: boolean | undefined;
        /**
         * Draw it large, with the label under the icon.
         *
         * Word's own rule: the one or two commands a tab exists for get the
         * height, and the rest sit in rows beside them. A ribbon where every
         * button is the same size is a wall, and the eye has nowhere to land.
         */
        prominent?: boolean | undefined;
        onclick: () => void;
      }
    | {
        kind: "menu";
        labelKey: string;
        icon?: IconName | undefined;
        items: MenuItem[];
      }
    | {
        kind: "text";
        labelKey: string;
        icon?: IconName | undefined;
        value: string;
        placeholderKey?: string | undefined;
        /**
         * Why it cannot be changed here, when it cannot: the value is defined
         * elsewhere (another file, a macro, `yaz.toml`). Shown on hover.
         */
        locked?: string | undefined;
        onchange: (value: string) => void;
      }
    | {
        kind: "select";
        labelKey: string;
        icon?: IconName | undefined;
        value: string;
        options: { value: string; label: string }[];
        /**
         * Why it cannot be changed here, when it cannot: the value is defined
         * elsewhere (another file, a macro, `yaz.toml`). Shown on hover.
         */
        locked?: string | undefined;
        onchange: (value: string) => void;
      }
    | {
        kind: "date";
        labelKey: string;
        icon?: IconName | undefined;
        /** Which of the three kinds of date this is. */
        choice: DateChoice;
        /** The chosen day as the document's language writes it. */
        formatted: string;
        /**
         * Why it cannot be changed here, when it cannot: the value is defined
         * elsewhere (another file, a macro, `yaz.toml`). Shown on hover.
         */
        locked?: string | undefined;
        onchange: (choice: DateChoice) => void;
      };

  /** A labelled cluster of controls. */
  export interface RibbonGroup {
    titleKey: string;
    controls: RibbonControl[];
  }

  /** One tab of the ribbon. */
  export interface RibbonTab {
    id: string;
    labelKey: string;
    groups: RibbonGroup[];
  }

  /**
   * A button on the tab strip itself, at the far end.
   *
   * For the two or three things that belong to no tab because they are wanted
   * from every one — compiling, and settings. Putting settings inside a tab
   * means someone looking for it has to guess which, and the guess is wrong
   * often enough that they stop looking.
   */
  export interface RibbonAction {
    id: string;
    labelKey: string;
    icon: IconName;
    disabled?: boolean | undefined;
    onclick: () => void;
    /** Shown on a right-click, when there is more than one way to do it. */
    menu?: MenuItem[] | undefined;
  }

  /**
   * How tall the ribbon is.
   *
   * Named sizes rather than a draggable edge. A ribbon dragged thin is a
   * ribbon whose labels are cut off, and one dragged tall is a window with no
   * document in it — neither is a state worth being able to reach, and both
   * are states a drag handle invites. Two sizes cover what the choice is
   * actually about: whether the commands get their labels and their large
   * button, or whether the document gets the height.
   */
  export type RibbonHeight = "compact" | "regular";

  interface Props {
    tabs: RibbonTab[];
    /** Buttons at the end of the tab strip, in order. */
    actions?: RibbonAction[] | undefined;
    /** Which way it runs. */
    orientation: "horizontal" | "vertical";
    /** Whether the body shows. The tab strip always does. */
    expanded: boolean;
    ontoggle: () => void;
    /** How tall the body is when it shows. */
    height: RibbonHeight;
  }

  let {
    tabs,
    actions = [],
    orientation,
    expanded,
    ontoggle,
    height,
  }: Props = $props();

  let active = $state<string | null>(null);

  /**
   * Whether the tab's commands go on past the edge.
   *
   * A ribbon narrower than its commands scrolls sideways, and nothing said
   * so: the last group was cut mid-word and looked like the end. An arrow at
   * the edge says there is more and brings it in.
   */
  let body = $state<HTMLElement | null>(null);
  let more = $state(false);

  function measure() {
    more =
      orientation !== "vertical" &&
      body !== null &&
      body.scrollWidth - body.clientWidth - Math.abs(body.scrollLeft) > 4;
  }

  $effect(() => {
    // Again when the tab changes, and when the window does.
    void active;
    void current;
    if (!body) {
      more = false;
      return;
    }
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(body);
    return () => watch.disconnect();
  });
  const current = $derived(tabs.find((tab) => tab.id === active) ?? tabs[0]);
  /** Which dropdown is open, by label. */
  let open = $state<string | null>(null);
  /** Which tab-strip action has its right-click menu showing. */
  let openAction = $state<string | null>(null);

  /**
   * Where an open dropdown sits, in window coordinates.
   *
   * Fixed to the window rather than positioned inside the ribbon. A ribbon
   * that scrolls is a ribbon whose menus are trapped in it — the body has to
   * be able to clip its own overflow, and an absolutely positioned menu inside
   * a clipping box is either cut off or turns the ribbon into a scroller,
   * which is not something a ribbon should be.
   */
  let anchor = $state<{ x: number; y: number; alignEnd: boolean } | null>(null);

  /** Take the position of the button a menu belongs to. */
  function anchorTo(event: MouseEvent, alignEnd = false) {
    const button = event.currentTarget as HTMLElement;
    const box = button.getBoundingClientRect();
    anchor = {
      x: alignEnd ? window.innerWidth - box.right : box.left,
      y: box.bottom,
      alignEnd,
    };
  }

  /** The menu's own position, as a style. */
  const anchorStyle = $derived(
    anchor
      ? `top:${anchor.y}px;${anchor.alignEnd ? "right" : "left"}:${anchor.x}px`
      : "",
  );

  function choose(tab: RibbonTab) {
    // Clicking the tab you are on collapses the ribbon, which is how a ribbon
    // gets out of the way without a separate control to learn.
    if (current?.id === tab.id && expanded) {
      ontoggle();
      return;
    }
    active = tab.id;
    if (!expanded) ontoggle();
  }

  function run(item: MenuItem) {
    open = null;
    if (item.disabled) return;
    void item.action?.();
  }
</script>

<!--
  One icon slot per control, drawn or empty.

  Always rendered, even with nothing in it, so a row of buttons lines up
  whether or not every one of them has a mark.
-->
{#snippet icon(name: IconName | undefined)}
  <span class="icon" aria-hidden="true">
    {#if name}
      <svg viewBox="0 0 16 16"><path d={ICONS[name]} /></svg>
    {/if}
  </span>
{/snippet}

<svelte:window
  onclick={() => {
    open = null;
    openAction = null;
  }}
/>

<section class="ribbon {orientation} {height}" class:collapsed={!expanded}>
  <div class="tabs" role="tablist" aria-label={t("ribbon-title")}>
    {#each tabs as tab (tab.id)}
      <button
        type="button"
        role="tab"
        class="tab"
        class:active={current?.id === tab.id && expanded}
        aria-selected={current?.id === tab.id && expanded}
        onclick={() => choose(tab)}
      >
        {t(tab.labelKey)}
      </button>
    {/each}

    <span class="tab-spacer"></span>

    {#each actions as action (action.id)}
      <div class="action-host">
        <button
          type="button"
          class="strip-action"
          disabled={action.disabled}
          title={t(action.labelKey)}
          aria-label={t(action.labelKey)}
          onclick={action.onclick}
          oncontextmenu={(event) => {
            if (!action.menu?.length) return;
            // The alternatives to the button's own job, where a right-click
            // already means "the other ways to do this".
            event.preventDefault();
            event.stopPropagation();
            const next = openAction === action.id ? null : action.id;
            if (next) anchorTo(event, true);
            openAction = next;
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS[action.icon]} /></svg>
        </button>

        {#if openAction === action.id && action.menu?.length}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <div
            class="dropdown"
            style={anchorStyle}
            role="menu"
            tabindex="-1"
            onclick={(event) => event.stopPropagation()}
            onkeydown={(event) => {
              if (event.key === "Escape") openAction = null;
            }}
          >
            {#each action.menu as item (item.labelKey)}
              <button
                type="button"
                class="item"
                role="menuitem"
                disabled={item.disabled}
                onclick={() => {
                  openAction = null;
                  if (!item.disabled) void item.action?.();
                }}
              >
                <span class="tick" aria-hidden="true">{item.checked ? "✓" : ""}</span>
                {@render icon(item.icon)}
                {item.literalLabel ? item.labelKey : t(item.labelKey)}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>

  {#if expanded && current}
    <div class="body" bind:this={body} onscroll={measure}>
      {#each current.groups as group (group.titleKey)}
        <div class="group">
          <div class="controls">
            {#each group.controls as control, index (index)}
              {#if control.kind === "action"}
                <button
                  type="button"
                  class="action"
                  class:large={control.prominent}
                  class:on={control.checked}
                  disabled={control.disabled}
                  onclick={control.onclick}
                >
                  {@render icon(control.icon)}
                  <span class="text">{t(control.labelKey)}</span>
                </button>
              {:else if control.kind === "menu"}
                <div class="dropdown-host">
                  <button
                    type="button"
                    class="action"
                    aria-haspopup="menu"
                    aria-expanded={open === control.labelKey}
                    onclick={(event) => {
                      event.stopPropagation();
                      const next = open === control.labelKey ? null : control.labelKey;
                      if (next) anchorTo(event);
                      open = next;
                    }}
                  >
                    {@render icon(control.icon)}
                    <span class="text">{t(control.labelKey)}</span>
                    <span class="caret" aria-hidden="true">▾</span>
                  </button>
                  {#if open === control.labelKey}
                    <!-- Stops a click inside the menu from reaching the
                         window handler that closes it. -->
                    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                    <div
                      class="dropdown"
                      style={anchorStyle}
                      role="menu"
                      tabindex="-1"
                      onclick={(event) => event.stopPropagation()}
                      onkeydown={(event) => {
                        if (event.key === "Escape") open = null;
                      }}
                    >
                      {#each control.items as item (item.labelKey)}
                        <button
                          type="button"
                          class="item"
                          role="menuitem"
                          disabled={item.disabled}
                          title={item.tooltip}
                          onclick={() => run(item)}
                        >
                          <span class="tick" aria-hidden="true"
                            >{item.checked ? "✓" : ""}</span
                          >
                          {@render icon(item.icon)}
                          {item.literalLabel ? item.labelKey : t(item.labelKey)}
                        </button>
                      {/each}
                    </div>
                  {/if}
                </div>
              {:else if control.kind === "text"}
                <label class="field">
                  {@render icon(control.icon)}
                  <span class="caption">{t(control.labelKey)}</span>
                  <input
                    type="text"
                    value={control.value}
                    readonly={control.locked !== undefined}
                    title={control.locked ?? control.value}
                    placeholder={control.placeholderKey ? t(control.placeholderKey) : ""}
                    onchange={(event) => control.onchange(event.currentTarget.value)}
                  />
                </label>
              {:else if control.kind === "date"}
                <div class="field">
                  {@render icon(control.icon)}
                  <span class="caption">{t(control.labelKey)}</span>
                  <select
                    value={control.choice.kind}
                    disabled={control.locked !== undefined}
                    title={control.locked}
                    onchange={(event) => {
                      const kind = event.currentTarget.value;
                      if (kind === "on") {
                        // Starting from today rather than from nothing: a date
                        // picker opened on an empty value makes the author
                        // find the current month before they can choose.
                        control.onchange({
                          kind: "on",
                          iso:
                            control.choice.kind === "on"
                              ? control.choice.iso
                              : new Date().toISOString().slice(0, 10),
                        });
                      } else if (kind === "today" || kind === "none") {
                        control.onchange({ kind });
                      }
                    }}
                  >
                    <option value="today">{t("date-today")}</option>
                    <option value="on">{t("date-on")}</option>
                    <option value="none">{t("date-none")}</option>
                    {#if control.choice.kind === "literal"}
                      <!-- Something the author wrote that this does not model.
                           Offered as itself so choosing another option is a
                           deliberate act rather than an accident of the list
                           having no entry for what is there. -->
                      <option value="literal">{control.choice.text}</option>
                    {/if}
                  </select>

                  {#if control.choice.kind === "on"}
                    <input
                      type="date"
                      value={control.choice.iso}
                      aria-label={t(control.labelKey)}
                      onchange={(event) =>
                        control.onchange({ kind: "on", iso: event.currentTarget.value })}
                    />
                    <!-- What the reader will see. LaTeX prints a fixed date
                         verbatim, so the author has to be shown it. -->
                    <span class="preview">{control.formatted}</span>
                  {/if}
                </div>
              {:else}
                <label class="field">
                  {@render icon(control.icon)}
                  <span class="caption">{t(control.labelKey)}</span>
                  <select
                    value={control.value}
                    disabled={control.locked !== undefined}
                    title={control.locked}
                    onchange={(event) => control.onchange(event.currentTarget.value)}
                  >
                    {#each control.options as option (option.value)}
                      <option value={option.value}>{option.label}</option>
                    {/each}
                  </select>
                </label>
              {/if}
            {/each}
          </div>
          <span class="group-title">{t(group.titleKey)}</span>
        </div>
      {/each}
    </div>
    {#if more}
      <button
        type="button"
        class="more"
        aria-label={t("ribbon-more")}
        title={t("ribbon-more")}
        onclick={() => body?.scrollBy({ left: body.clientWidth * 0.7, behavior: "smooth" })}
      >›</button>
    {/if}
  {/if}
</section>

<style>
  .ribbon {
    display: flex;
    flex-direction: column;
    background: var(--yaz-bg-secondary);
    border-block-end: 1px solid var(--yaz-border);
    flex: none;
    position: relative;
  }

  /* Vertical: the tabs run down the side and the groups stack, for a wide
     screen where height is the scarce direction. */
  .ribbon.vertical {
    flex-direction: row;
    border-block-end: none;
    border-inline-end: 1px solid var(--yaz-border);
    block-size: 100%;
    max-inline-size: 22rem;
  }

  .tabs {
    display: flex;
    gap: var(--yaz-space-1);
    padding: 0 var(--yaz-space-2);
    border-block-end: 1px solid var(--yaz-border);
  }

  .ribbon.vertical .tabs {
    flex-direction: column;
    border-block-end: none;
    border-inline-end: 1px solid var(--yaz-border);
    padding: var(--yaz-space-2) 0;
  }

  .tab {
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-secondary);
    background: none;
    border: none;
    border-block-end: 2px solid transparent;
    padding: var(--yaz-space-2) var(--yaz-space-3);
    cursor: pointer;
    white-space: nowrap;
  }

  .tab:hover {
    color: var(--yaz-text-primary);
  }

  /* Pushes the strip's own buttons to the far end, where the eye goes looking
     for the things that belong to no tab. */
  .tab-spacer {
    flex: 1;
  }

  .action-host {
    position: relative;
    display: flex;
    align-items: center;
  }

  .strip-action {
    display: flex;
    align-items: center;
    justify-content: center;
    inline-size: 1.75rem;
    block-size: 1.75rem;
    margin-inline: 1px;
    padding: 0;
    background: none;
    border: none;
    border-radius: var(--yaz-radius-sm);
    color: var(--yaz-text-muted);
    cursor: pointer;
  }

  .strip-action svg {
    inline-size: 0.9375rem;
    block-size: 0.9375rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .strip-action:hover:not(:disabled) {
    background: var(--yaz-bg-hover);
    color: var(--yaz-text-primary);
  }

  .strip-action:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .tab.active {
    color: var(--yaz-accent);
    border-block-end-color: var(--yaz-accent);
  }

  .ribbon.vertical .tab {
    border-block-end: none;
    border-inline-start: 2px solid transparent;
    text-align: start;
  }

  .ribbon.vertical .tab-spacer {
    flex: 0;
    block-size: var(--yaz-space-2);
  }

  .ribbon.vertical .tab.active {
    border-inline-start-color: var(--yaz-accent);
  }

  .body {
    display: flex;
    align-items: stretch;
    gap: var(--yaz-space-2);
    padding: var(--yaz-space-2) var(--yaz-space-3);
    /* One height for every tab.
    
       Without this the strip is as tall as whatever the chosen tab holds, so
       Document — which has a full-height command in it — stood taller than
       Start, and switching tabs moved the whole document up and down under the
       cursor. The number is the tallest a group gets: a large action at 4.5rem,
       its group title, the gap between them, and the padding above and below.
       A tab with nothing that tall now sits in a box of the same size rather
       than shrinking it. */
    min-block-size: 6.75rem;
    /* Clipping is safe now that the menus are fixed to the window. A ribbon
       narrower than its commands still has to end somewhere, and scrolling it
       is better than pushing the window wider than the screen. */
    overflow-x: auto;
    overflow-y: hidden;
  }

  /* More commands past the edge: said, and one press brings them in. */
  .more {
    position: absolute;
    inset-block-end: 0;
    inset-inline-end: 0;
    block-size: 6.75rem;
    inline-size: 1.75rem;
    padding: 0;
    font-size: 1.25rem;
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-secondary);
    border: 0;
    border-inline-start: 1px solid var(--yaz-border);
    cursor: pointer;
  }

  .more:hover {
    color: var(--yaz-accent);
  }

  .ribbon.vertical .body {
    flex-direction: column;
    overflow-x: hidden;
    overflow-y: auto;
    /* Down the side, height is the long dimension and there is nothing to
       keep steady. */
    min-block-size: 0;
  }

  /* Groups are separated by a rule, which is what makes a ribbon scannable —
     the eye finds the group first and the control inside it second. */
  .group {
    display: flex;
    flex-direction: column;
    gap: var(--yaz-space-1);
    padding-inline-end: var(--yaz-space-3);
    border-inline-end: 1px solid var(--yaz-border);
  }

  .group:last-child {
    border-inline-end: none;
  }

  /* Vertical: one control per row, because the ribbon is the narrow dimension
     now and columns of three would be columns nobody can read. */
  .ribbon.vertical .controls {
    grid-auto-flow: row;
    grid-template-rows: none;
    grid-auto-columns: auto;
  }

  .ribbon.vertical .controls > :global(.action.large) {
    grid-row: auto;
  }

  .ribbon.vertical .group {
    border-inline-end: none;
    border-block-end: 1px solid var(--yaz-border);
    padding-block-end: var(--yaz-space-2);
  }

  /* Small controls stack three deep in a column and the columns run along,
     which is what gives a ribbon its shape: a tall group is one important
     command, a wide group is many small ones.

     A grid rather than a wrapping column of flex, which is what this was. A
     column-wrap flex container does not grow its width to fit the columns it
     wrapped into — so the last control of a group sat outside the group's box
     and over the top of the group beside it. A grid's columns are part of its
     size, so the group is as wide as what is in it and the rule between groups
     lands where it should.

     `max-content` columns: a control is as wide as its label, and a group of
     three short ones is narrower than a group of three long ones. */
  .controls {
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(3, auto);
    grid-auto-columns: max-content;
    align-content: start;
    gap: 2px;
  }

  /* The one that fills the group's height spans the rows the others share. */
  .controls > :global(.action.large) {
    grid-row: span 3;
  }

  /* Compact: everything on one line, labels and all. The large button loses
     its height with the rest — a tall button in a short ribbon is a button
     sticking out of it. */
  .ribbon.compact .controls {
    grid-template-rows: auto;
    align-items: center;
  }

  /* One row, so nothing spans three of them. */
  .ribbon.compact .controls > :global(.action.large) {
    grid-row: auto;
  }

  .ribbon.compact .group-title {
    display: none;
  }

  .ribbon.compact .action.large {
    flex-direction: row;
    block-size: auto;
    min-inline-size: 0;
    padding: 2px var(--yaz-space-2);
    gap: var(--yaz-space-2);
  }

  .ribbon.compact .action.large .icon {
    inline-size: 1rem;
    block-size: 1rem;
  }

  .ribbon.compact .action.large .icon svg {
    inline-size: 0.875rem;
    block-size: 0.875rem;
  }

  .ribbon.compact .body {
    padding-block: var(--yaz-space-1);
    /* Compact is one row of small controls whichever tab it is, so this only
       has to stop the box collapsing on a tab with a short group. */
    min-block-size: 2.25rem;
  }

  .group-title {
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-muted);
    text-align: center;
  }

  /* The ordinary size: icon and label side by side, three to a column. */
  .action {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    background: none;
    border: 1px solid transparent;
    border-radius: var(--yaz-radius-sm);
    padding: 2px var(--yaz-space-2);
    cursor: pointer;
    white-space: nowrap;
    text-align: start;
  }

  /* The command a tab exists for: full height, label beneath a larger icon. */
  .action.large {
    flex-direction: column;
    justify-content: center;
    gap: var(--yaz-space-1);
    block-size: 4.5rem;
    min-inline-size: 4rem;
    padding: var(--yaz-space-2);
  }

  .action.large .icon {
    inline-size: 1.5rem;
    block-size: 1.5rem;
  }

  .action.large .icon svg {
    inline-size: 1.375rem;
    block-size: 1.375rem;
  }

  .action:hover:not(:disabled) {
    background: var(--yaz-bg-hover);
  }

  .action:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .action.on {
    background: var(--yaz-bg-active);
    border-color: var(--yaz-border);
    color: var(--yaz-accent);
  }

  .icon {
    inline-size: 1rem;
    block-size: 1rem;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--yaz-text-muted);
  }

  .icon svg {
    inline-size: 0.875rem;
    block-size: 0.875rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .action:hover:not(:disabled) .icon,
  .action.on .icon,
  .item:hover:not(:disabled) .icon {
    color: currentColor;
  }

  .text {
    white-space: nowrap;
  }

  .caret {
    font-size: 0.6rem;
    color: var(--yaz-text-muted);
  }

  /* The wrapper a menu's popover is positioned against.
     Its button fills it, so a menu control is the same width as the plain
     buttons stacked above and below it in the same grid column. */
  .dropdown-host {
    position: relative;
    display: flex;
  }

  .dropdown-host > .action {
    inline-size: 100%;
  }

  /* Fixed to the window, so a menu is never clipped by the ribbon it opens
     from and the ribbon is free to clip its own overflow. */
  .dropdown {
    position: fixed;
    z-index: 30;
    min-inline-size: 12rem;
    background: var(--yaz-bg-overlay);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-md);
    box-shadow: var(--yaz-shadow-overlay);
    padding: var(--yaz-space-1) 0;
  }

  .item {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    inline-size: 100%;
    text-align: start;
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    background: none;
    border: none;
    padding: var(--yaz-space-1) var(--yaz-space-3);
    cursor: pointer;
  }

  .item:hover:not(:disabled) {
    background: var(--yaz-bg-hover);
  }

  .item:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .tick {
    inline-size: 0.75rem;
    color: var(--yaz-accent);
  }

  .field {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-secondary);
    padding: 2px var(--yaz-space-2);
  }

  .caption {
    white-space: nowrap;
    min-inline-size: 3.5rem;
  }

  .preview {
    color: var(--yaz-text-muted);
    white-space: nowrap;
  }

  input[type="date"] {
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    padding: 2px var(--yaz-space-2);
  }

  input[type="text"],
  select {
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    padding: 2px var(--yaz-space-2);
    min-inline-size: 9rem;
  }

  /*
    A narrow window (the same width `App.svelte` switches layouts at).

    Seven tabs do not fit across a phone, so the strip scrolls sideways under a
    finger — and the strip's own buttons stay pinned at its end, because
    Compile scrolled out of sight is Compile nobody finds. The body scrolls the
    same way rather than wrapping: a ribbon three rows tall on a screen this
    short would leave no document to write in.
  */
  @media (max-width: 720px) {
    .ribbon.horizontal .tabs {
      overflow-x: auto;
      scrollbar-width: none;
      padding-inline-end: 0;
    }

    .ribbon.horizontal .tab {
      padding: var(--yaz-space-3) var(--yaz-space-3);
    }

    .ribbon.horizontal .action-host {
      position: sticky;
      inset-inline-end: 0;
      background: var(--yaz-bg-secondary);
    }

    /* Two pinned buttons pinned to the same edge would sit on top of each
       other, so the one before last stands a button's width in. */
    .ribbon.horizontal .action-host:nth-last-child(2) {
      inset-inline-end: calc(2.5rem + 2px);
    }

    .ribbon.horizontal .strip-action {
      inline-size: 2.5rem;
      block-size: 2.5rem;
    }

    .ribbon.horizontal .body {
      overflow-x: auto;
      scrollbar-width: none;
    }

    .ribbon.horizontal .group {
      flex: none;
    }
  }
</style>
