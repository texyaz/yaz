<!--
  The title bar.

  The window is undecorated, so this row *is* the title bar and owes the user
  everything the system bar was providing: dragging, double-click to maximise,
  and the three buttons.

  # What else lives here

  The menus have gone to the ribbon. What is left is the handful of things you
  reach for without thinking about which part of the application they belong
  to — save, undo, redo, find — plus the switch for whether saving happens by
  itself. They are here rather than in the ribbon for the same reason a car
  puts the indicator stalk on the column and the radio in the dashboard: not
  everything belongs in the same place just because it is a control.

  The avatar is the account control. Where a web server asks who is there
  (ADR-0033) it is the person, with the way to sign out; everywhere else it is
  a stub, drawn as one, that holds the space.
-->
<script lang="ts">
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import Account from "./Account.svelte";
  import type { Snippet } from "svelte";
  import { t } from "./i18n";
  import { ICONS } from "./icons";
  import type { MenuItem } from "./MenuBar.svelte";
  import type { SearchOptions } from "./editor/search";
  import type { CollabBar } from "./collab/presence";

  interface Props {
    /** Shown in the middle, where a title bar puts it. */
    title: string;
    /**
     * The session, when the project is shared. Where the dirty mark and the
     * autosave toggle were: in a session the host writes the folder, so there
     * is nothing to toggle and nothing that waits for a save.
     */
    collab?: CollabBar | null;
    /** Go to where one of the others is, by their place in `collab.people`. */
    onperson?: ((index: number) => void) | undefined;
    /** Whether there is anything to save. */
    dirty: boolean;
    canSave: boolean;
    onsave: () => void;
    /** Whether saving happens by itself. */
    autosave: boolean;
    onautosave: (on: boolean) => void;
    onundo: () => void;
    onredo: () => void;
    /** What is in the search box. */
    search: string;
    onsearch: (value: string) => void;
    /** How the query is read. */
    options: SearchOptions;
    onoptions: (options: SearchOptions) => void;
    /** How many matches there are, for the count beside the box. */
    matches: number;
    /** Whether the replace row is showing. */
    replacing: boolean;
    onreplacing: (open: boolean) => void;
    /** What is in the replace box. */
    replacement: string;
    onreplacement: (value: string) => void;
    /** Replace the match nearest the caret, or every one. */
    onreplaceone: () => void;
    onreplaceall: () => void;
    /** Return in the search box: go to the next match. */
    onenter?: (() => void) | undefined;
    /** The matches, drawn hanging under the box while there are any to show. */
    results?: Snippet | undefined;
    /** A click outside the box and its results. */
    onresultsclose?: (() => void) | undefined;
    /**
     * What can be done with the project as a whole.
     *
     * Behind the mark in the corner, which is where every application with a
     * mark in that corner puts opening and closing — and where somebody who has
     * just installed yaz looks first, before they know there is a ribbon.
     */
    projectMenu: MenuItem[];
  }

  let {
    title,
    collab = null,
    onperson,
    dirty,
    canSave,
    onsave,
    autosave,
    onautosave,
    onundo,
    onredo,
    search,
    onsearch,
    options,
    onoptions,
    matches,
    replacing,
    onreplacing,
    replacement,
    onreplacement,
    onreplaceone,
    onreplaceall,
    onenter,
    results,
    onresultsclose,
    projectMenu,
  }: Props = $props();

  /**
   * The search field, so a shortcut can put the caret in it.
   *
   * Bound out to the shell rather than reached for by id: the field is this
   * component's, and finding it by selector would break the first time the
   * markup gained a wrapper.
   */
  let field = $state<HTMLInputElement>();
  let finder = $state<HTMLDivElement>();

  // A click anywhere but the box and its results puts the results away.
  $effect(() => {
    if (!results) return;
    const away = (event: PointerEvent) => {
      if (finder && !finder.contains(event.target as Node)) onresultsclose?.();
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  });

  /** What the session's state is called, in the page's language. */
  function stateLabel(bar: CollabBar): string {
    if (bar.state === "ready" && bar.unsent) return t("collab-state-unsent");
    switch (bar.state) {
      case "starting":
        return t("collab-state-starting");
      case "ready":
        return t("collab-state-ready");
      case "reconnecting":
        return t("collab-state-reconnecting");
      case "unavailable":
        return t("collab-state-unavailable");
      case "restarted":
        return t("collab-state-restarted");
      case "incompatible":
        return t("collab-state-incompatible");
    }
  }

  export function focusSearch(): void {
    field?.focus();
    field?.select();
  }

  /**
   * The three switches, drawn as letters rather than as icons.
   *
   * `Aa`, `ab|` and `.*` are what every editor uses for these, and they read
   * as what they do without a legend — which a drawn glyph for "whole word"
   * does not.
   */
  const SWITCHES: {
    key: keyof SearchOptions;
    mark: string;
    labelKey: string;
  }[] = [
    { key: "matchCase", mark: "Aa", labelKey: "search-match-case" },
    { key: "wholeWord", mark: "ab", labelKey: "search-whole-word" },
    { key: "regex", mark: ".*", labelKey: "search-regex" },
  ];

  /** Whether the project menu is showing, and which flyout inside it. */
  let menuOpen = $state(false);
  let flyout = $state<string | null>(null);

  function choose(item: MenuItem) {
    if (item.disabled) return;
    if (item.items) {
      flyout = flyout === item.labelKey ? null : item.labelKey;
      return;
    }
    menuOpen = false;
    flyout = null;
    void item.action?.();
  }

  /**
   * Close on a click anywhere else.
   *
   * On the window rather than on a backdrop element: a backdrop would swallow
   * the click that closed it, so dismissing the menu and pressing the button
   * underneath would take two clicks.
   */
  $effect(() => {
    if (!menuOpen) return;
    const dismiss = () => {
      menuOpen = false;
      flyout = null;
    };
    window.addEventListener("click", dismiss);
    return () => window.removeEventListener("click", dismiss);
  });

  const appWindow = getCurrentWindow();
  let maximized = $state(false);

  async function syncMaximized() {
    try {
      maximized = await appWindow.isMaximized();
    } catch {
      // Not running under Tauri — a browser preview, or a test.
    }
  }

  $effect(() => {
    void syncMaximized();
    let stop: (() => void) | undefined;
    void appWindow
      .onResized(() => void syncMaximized())
      .then((unlisten) => (stop = unlisten))
      .catch(() => {});
    return () => stop?.();
  });
</script>

<header class="bar">
  <div class="mark-host">
    <button
      type="button"
      class="logo"
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      title={t("titlebar-project-menu")}
      aria-label={t("titlebar-project-menu")}
      onclick={(event) => {
        event.stopPropagation();
        menuOpen = !menuOpen;
        flyout = null;
      }}
    >
      y
    </button>

    {#if menuOpen}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="menu"
        role="menu"
        tabindex="-1"
        onclick={(event) => event.stopPropagation()}
        onkeydown={(event) => {
          if (event.key === "Escape") {
            menuOpen = false;
            flyout = null;
          }
        }}
      >
        {#each projectMenu as item (item.labelKey)}
          {#if item.separatorBefore}
            <span class="separator"></span>
          {/if}
          <button
            type="button"
            class="item"
            role="menuitem"
            disabled={item.disabled}
            title={item.tooltip}
            aria-haspopup={item.items ? "menu" : undefined}
            aria-expanded={item.items ? flyout === item.labelKey : undefined}
            onclick={() => choose(item)}
          >
            <span class="glyph" aria-hidden="true">
              {#if item.icon && ICONS[item.icon]}
                <svg viewBox="0 0 16 16"><path d={ICONS[item.icon]} /></svg>
              {/if}
            </span>
            <span class="label">{t(item.labelKey)}</span>
            {#if item.items}<span class="more" aria-hidden="true">›</span>{/if}
          </button>

          {#if item.items && flyout === item.labelKey}
            <!-- Opened downward rather than sideways: the mark is in the very
                 corner, so a flyout to the left would be off the window. -->
            <div class="flyout" role="menu">
              {#each item.items as entry (entry.labelKey)}
                <button
                  type="button"
                  class="item"
                  role="menuitem"
                  disabled={entry.disabled}
                  title={entry.tooltip}
                  onclick={() => choose(entry)}
                >
                  <span class="glyph" aria-hidden="true"></span>
                  <span class="label"
                    >{entry.literalLabel
                      ? entry.labelKey
                      : t(entry.labelKey)}</span
                  >
                </button>
              {/each}
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  </div>

  <div class="tools">
    {#if collab}
      <!-- In a session the host writes the folder, so there is no mode to
           choose and nothing waiting to be saved: the bar says how the session
           stands and who else is in it. -->
      <span
        class="session"
        class:trouble={collab.state !== "ready" && collab.state !== "starting"}
        role="status"
        title={stateLabel(collab)}
        aria-label={stateLabel(collab)}
        data-collab-state={collab.state}
      >
        <span class="session-dot" aria-hidden="true"></span>
        <span class="session-text">{stateLabel(collab)}</span>
      </span>
      {#each collab.people as person, index (index)}
        <!-- A button: where somebody is, is somewhere to go. -->
        <button
          type="button"
          class="person"
          style:background={`var(--yaz-presence-${person.colour})`}
          title={person.file ? `${person.name} — ${person.file}` : person.name}
          aria-label={person.file ? `${person.name} — ${person.file}` : person.name}
          disabled={!person.file}
          onclick={() => onperson?.(index)}
        >
          {#if person.picture}
            <img src={person.picture} alt="" referrerpolicy="no-referrer" />
          {:else}
            {person.initials}
          {/if}
        </button>
      {/each}
    {:else}
      <!-- Saving by itself is a mode, so it is a toggle that shows which state
           it is in rather than what it would do. -->
      <button
        type="button"
        class="tool"
        class:on={autosave}
        title={t(autosave ? "titlebar-autosave-on" : "titlebar-autosave-off")}
        aria-label={t(autosave ? "titlebar-autosave-on" : "titlebar-autosave-off")}
        aria-pressed={autosave}
        onclick={() => onautosave(!autosave)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 2.5a5.5 5.5 0 103.9 1.6" />
          <path d="M12 1v3.2H8.8" />
        </svg>
      </button>
    {/if}

    <button
      type="button"
      class="tool"
      class:dirty={dirty && !collab}
      disabled={!canSave}
      title={t("menu-file-save")}
      aria-label={t("menu-file-save")}
      onclick={onsave}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 3h7.5L13 5.5V13H3zM5.5 3v3.5h5V3M5.5 13V9h5v4" />
      </svg>
    </button>

    <button
      type="button"
      class="tool"
      title={t("menu-edit-undo")}
      aria-label={t("menu-edit-undo")}
      onclick={onundo}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M6 5.5H10a3 3 0 010 6H6M6 5.5L8.5 3M6 5.5L8.5 8" />
      </svg>
    </button>

    <button
      type="button"
      class="tool"
      title={t("menu-edit-redo")}
      aria-label={t("menu-edit-redo")}
      onclick={onredo}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M10 5.5H6a3 3 0 000 6h4M10 5.5L7.5 3M10 5.5L7.5 8" />
      </svg>
    </button>
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <h1 class="drag" data-tauri-drag-region ondblclick={() => appWindow.toggleMaximize()}>
    <span class="title-text" data-tauri-drag-region>{title}</span>
  </h1>

  <!--
    The switches live inside the field, where every editor puts them, and the
    replace row hangs below it rather than beside it — a second box on the same
    line would halve the width of both on a narrow window.
  -->
  <div class="finder" bind:this={finder}>
    <label class="search">
      <span class="visually-hidden">{t("menu-edit-find")}</span>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M7 2.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9zM10.5 10.5L14 14" />
      </svg>
      <input
        bind:this={field}
        type="search"
        value={search}
        placeholder={t("titlebar-search")}
        oninput={(event) => onsearch(event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === "Escape") onsearch("");
          if (event.key === "Enter") onenter?.();
        }}
      />

      {#if search}
        <!-- How many there are, which is the first thing anybody wants to know
             and the thing a results tab makes them look away to find. -->
        <span class="count">{matches}</span>
      {/if}

      {#each SWITCHES as toggle (toggle.key)}
        <button
          type="button"
          class="switch"
          class:on={options[toggle.key]}
          aria-pressed={options[toggle.key]}
          title={t(toggle.labelKey)}
          aria-label={t(toggle.labelKey)}
          onclick={() =>
            onoptions({ ...options, [toggle.key]: !options[toggle.key] })}
        >
          {toggle.mark}
        </button>
      {/each}

      <button
        type="button"
        class="switch"
        class:on={replacing}
        aria-pressed={replacing}
        aria-expanded={replacing}
        title={t("search-replace-toggle")}
        aria-label={t("search-replace-toggle")}
        onclick={() => onreplacing(!replacing)}
      >
        ⇄
      </button>
    </label>

    {#if replacing}
      <label class="replace">
        <span class="visually-hidden">{t("search-replace")}</span>
        <input
          type="text"
          value={replacement}
          placeholder={t("search-replace")}
          oninput={(event) => onreplacement(event.currentTarget.value)}
          onkeydown={(event) => {
            if (event.key === "Enter") onreplaceone();
            if (event.key === "Escape") onreplacing(false);
          }}
        />
        <button
          type="button"
          class="switch"
          disabled={matches === 0}
          title={t("search-replace-one")}
          aria-label={t("search-replace-one")}
          onclick={onreplaceone}
        >
          ⇥
        </button>
        <button
          type="button"
          class="switch"
          disabled={matches === 0}
          title={t("search-replace-all")}
          aria-label={t("search-replace-all")}
          onclick={onreplaceall}
        >
          ⇉
        </button>
      </label>
    {/if}

    {#if results}
      <div class="results" class:below-replace={replacing}>
        {@render results()}
      </div>
    {/if}
  </div>

  <Account />

  <div class="controls">
    <button
      type="button"
      class="control"
      aria-label={t("window-minimise")}
      onclick={() => appWindow.minimize()}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5h10" /></svg>
    </button>
    <button
      type="button"
      class="control"
      aria-label={maximized ? t("window-restore") : t("window-maximise")}
      onclick={() => appWindow.toggleMaximize()}
    >
      {#if maximized}
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 2.5V0.5h7v7h-2" /><rect x="0.5" y="2.5" width="7" height="7" />
        </svg>
      {:else}
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <rect x="0.5" y="0.5" width="9" height="9" />
        </svg>
      {/if}
    </button>
    <button
      type="button"
      class="control close"
      aria-label={t("window-close")}
      onclick={() => appWindow.close()}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0l10 10M10 0L0 10" /></svg>
    </button>
  </div>
</header>

<style>
  /* A yaz served to a browser (ADR-0030): the tab is the browser's to
     minimise and close, so the buttons that would do it are not drawn. */
  :global(:root[data-host="web"]) .controls {
    display: none;
  }

  /* With them gone the account control is the last thing in the bar and sat
     against the window's edge. It gets the inset the bar has on its other
     side, at every width: this is more specific than the narrow rule below,
     which keeps its smaller inset for the desktop. */
  :global(:root[data-host="web"]) .bar {
    padding-inline-end: var(--yaz-space-3);
  }

  .bar {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-2);
    block-size: 3rem;
    padding-inline-start: var(--yaz-space-3);
    background: var(--yaz-bg-tertiary);
    border-block-end: 1px solid var(--yaz-border);
    flex: none;
    user-select: none;
  }

  .mark-host {
    position: relative;
    /* The bar is draggable; this is not, or the menu could not be opened. */
    -webkit-app-region: no-drag;
  }

  .menu {
    position: absolute;
    inset-block-start: calc(100% + var(--yaz-space-1));
    inset-inline-start: 0;
    z-index: 20;
    min-inline-size: 14rem;
    padding: var(--yaz-space-1);
    background: var(--yaz-bg-secondary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    box-shadow: 0 4px 12px rgb(0 0 0 / 30%);
  }

  .menu .item {
    inline-size: 100%;
    display: grid;
    grid-template-columns: 1.2em 1fr auto;
    align-items: center;
    gap: var(--yaz-space-2);
    font: inherit;
    text-align: start;
    padding: var(--yaz-space-1) var(--yaz-space-2);
    color: var(--yaz-text-primary);
    background: none;
    border: none;
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  .menu .item:hover:not(:disabled) {
    background: var(--yaz-bg-hover);
  }

  .menu .item:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .menu .glyph svg {
    inline-size: 1em;
    block-size: 1em;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .menu .more {
    color: var(--yaz-text-muted);
  }

  .separator {
    display: block;
    block-size: 1px;
    margin: var(--yaz-space-1) 0;
    background: var(--yaz-border);
  }

  /* Indented rather than beside: see the comment on the markup. */
  .flyout {
    padding-inline-start: var(--yaz-space-4);
  }

  .logo {
    font: inherit;
    padding: 0 var(--yaz-space-1);
    background: none;
    border: none;
    cursor: pointer;
    font-family: var(--yaz-font-prose);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--yaz-accent);
    inline-size: 1.5rem;
    text-align: center;
  }

  .tools {
    display: flex;
    gap: 2px;
  }

  .tool {
    display: flex;
    align-items: center;
    justify-content: center;
    inline-size: 1.875rem;
    block-size: 1.875rem;
    padding: 0;
    background: none;
    border: none;
    border-radius: var(--yaz-radius-sm);
    color: var(--yaz-text-muted);
    cursor: pointer;
  }

  .tool svg {
    inline-size: 1rem;
    block-size: 1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .tool:hover:not(:disabled) {
    background: var(--yaz-bg-hover);
    color: var(--yaz-text-primary);
  }

  .tool:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .tool.on {
    color: var(--yaz-accent);
  }

  /* How a shared session stands, where the save toggle would be. */
  .session {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding-inline: 0.5rem;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-muted);
  }

  .session-dot {
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    background: var(--yaz-success);
  }

  .session.trouble {
    color: var(--yaz-warning);
  }

  .session.trouble .session-dot {
    background: var(--yaz-warning);
  }

  .person {
    display: flex;
    align-items: center;
    justify-content: center;
    inline-size: 1.5rem;
    block-size: 1.5rem;
    margin-block: auto;
    border-radius: 50%;
    overflow: hidden;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--yaz-text-on-accent);
    padding: 0;
    border: 0;
    cursor: pointer;
  }

  .person:disabled {
    cursor: default;
  }

  .person:focus-visible {
    outline: 2px solid var(--yaz-accent);
    outline-offset: 2px;
  }

  .person img {
    inline-size: 100%;
    block-size: 100%;
    object-fit: cover;
  }

  /* Unsaved work is worth one dot, not a dialogue. */
  .tool.dirty {
    color: var(--yaz-warning);
  }

  .drag {
    flex: 1;
    margin: 0;
    text-align: center;
    font-size: var(--yaz-font-size-sm);
    font-weight: 400;
    color: var(--yaz-text-muted);
    block-size: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }

  .title-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /*
    The field and its replace row, stacked.

    Absolutely positioned below the bar rather than growing it: a title bar
    that changed height when the replace row opened would move the ribbon, the
    tab strip and the document with it.
  */
  .finder {
    position: relative;
    display: flex;
    flex-direction: column;
    -webkit-app-region: no-drag;
  }

  /* Under the box, over the workspace: the list belongs to the search, and
     the document keeps its panes. */
  .results {
    position: absolute;
    inset-block-start: calc(100% + var(--yaz-space-1));
    inset-inline-end: 0;
    z-index: 14;
    inline-size: min(34rem, 92vw);
    max-block-size: min(60vh, 32rem);
    overflow: auto;
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-md);
    box-shadow: var(--yaz-shadow-overlay);
  }

  .results.below-replace {
    inset-block-start: calc(200% + var(--yaz-space-2) * 2);
  }

  .replace {
    position: absolute;
    inset-block-start: calc(100% + var(--yaz-space-1));
    inset-inline: 0;
    z-index: 15;
    display: flex;
    align-items: center;
    gap: var(--yaz-space-1);
    padding: var(--yaz-space-1);
    background: var(--yaz-bg-secondary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    box-shadow: 0 2px 8px rgb(0 0 0 / 25%);
  }

  .replace input {
    flex: 1;
    min-inline-size: 0;
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    padding: 0 var(--yaz-space-1);
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
  }

  /* How many matches, quietly: it is a number you glance at, not read. */
  .count {
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-muted);
    padding-inline: var(--yaz-space-1);
    white-space: nowrap;
  }

  .switch {
    font: inherit;
    font-size: 0.75rem;
    line-height: 1;
    min-inline-size: 1.6em;
    padding: 0.25em;
    color: var(--yaz-text-muted);
    background: none;
    border: 1px solid transparent;
    border-radius: var(--yaz-radius-sm);
    cursor: pointer;
  }

  .switch:hover:not(:disabled) {
    background: var(--yaz-bg-hover);
    color: var(--yaz-text-primary);
  }

  /* On, rather than merely hovered — the state of these is what the results
     depend on, so it has to be readable at a glance. */
  .switch.on {
    color: var(--yaz-text-primary);
    background: var(--yaz-bg-hover);
    border-color: var(--yaz-accent);
  }

  .switch:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .search {
    display: flex;
    align-items: center;
    gap: var(--yaz-space-1);
    background: var(--yaz-bg-primary);
    border: 1px solid var(--yaz-border);
    border-radius: var(--yaz-radius-sm);
    padding: var(--yaz-space-1) var(--yaz-space-2);
    color: var(--yaz-text-muted);
  }

  .search svg {
    inline-size: 0.75rem;
    block-size: 0.75rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    flex: none;
  }

  .search input {
    font: inherit;
    font-size: var(--yaz-font-size-sm);
    color: var(--yaz-text-primary);
    background: none;
    border: none;
    outline: none;
    inline-size: 10rem;
    padding: 2px 0;
  }

  .controls {
    display: flex;
    margin-inline-start: var(--yaz-space-2);
  }

  .control {
    display: flex;
    align-items: center;
    justify-content: center;
    inline-size: 2.75rem;
    block-size: 3rem;
    padding: 0;
    background: none;
    border: none;
    color: var(--yaz-text-secondary);
    cursor: pointer;
  }

  .control svg {
    inline-size: 0.625rem;
    block-size: 0.625rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
  }

  .control:hover {
    background: var(--yaz-bg-hover);
    color: var(--yaz-text-primary);
  }

  .control.close:hover {
    background: var(--yaz-error);
    color: var(--yaz-text-on-accent);
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /*
    A narrow window (the same width `App.svelte` switches layouts at).

    The bar keeps what is reached for constantly — the project menu, save, and
    find — and gives up what a phone has no room or no use for: the title that
    only filled the space between them, and undo and redo, which a touch
    keyboard already has. The search field takes the room that frees.
  */
  @media (max-width: 720px) {
    .bar {
      padding-inline-end: var(--yaz-space-2);
    }

    .drag {
      display: none;
    }

    /* Undo and redo: the third and fourth of the four tools. */
    .tools .tool:nth-child(n + 3) {
      display: none;
    }

    .finder {
      flex: 1;
      min-inline-size: 0;
    }

    .search {
      min-inline-size: 0;
    }

    .search :global(input) {
      min-inline-size: 0;
      inline-size: 100%;
    }
  }
</style>
