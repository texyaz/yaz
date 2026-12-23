/**
 * The AI writing tab: every AI sentence in the paper, the passage it rests
 * on, and the author's two decisions — proof it or throw it out (ADR-0037 §4,
 * ADR-0039).
 *
 * The whole paper, not just the file in the editor: a sentence in a chapter
 * file is as unchecked as one in `main.tex`, and someone using yaz alone has
 * no other place that lists them. Grouped by file and section, filtered by
 * status and by how well the highlight says the source backs the sentence,
 * and searchable.
 *
 * Built from plain DOM, because a view gets an `HTMLElement` and nothing else
 * (ADR-0005). Re-read when the document changes, debounced: the tab is never
 * on the keystroke path (ADR-0015).
 */

import type { ViewHandle, ZoteroHighlight } from "@yaz/api";

import type { Entry } from "./journal";
import { wordDiff, normalise } from "./marks";
import {
  splitComment,
  supportOf,
  weakest,
  type PaperMark,
  type Support,
} from "./project";
import type { Status, Writing } from "./writing";

type Filter = "todo" | "edited" | "weak" | "missing" | "proofed" | "all";
type Scope = "paper" | "file";

const FILTERS: Filter[] = ["todo", "edited", "weak", "missing", "proofed", "all"];

/** Wait this long after the last change before reading the paper again. */
const SETTLE_MS = 400;

/** One mark with everything the tab shows about it. */
interface Row {
  mark: PaperMark;
  status: Status;
  /** Highlights by key; `null` where the library has none. */
  found: (ZoteroHighlight | null)[];
  support: Support | null;
}

/** How many words of a sentence name it in the list. */
const OPENING_WORDS = 7;

/**
 * The first words of a sentence, as a name for its row.
 *
 * Not the sentence: the tab once repeated every one in full, which made it a
 * second, worse copy of the paper beside the paper. Citations and commands are
 * dropped, since a row that starts `\citep{…}` names nothing.
 */
function opening(body: string): string {
  const words = normalise(body)
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])*(?:\{[^{}]*\})?/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  return words.length > OPENING_WORDS
    ? `${words.slice(0, OPENING_WORDS).join(" ")} …`
    : words.join(" ");
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mountWritingView(
  writing: Writing,
  container: HTMLElement,
): ViewHandle {
  const { app } = writing;
  const t = (key: string, params?: Record<string, string | number>) =>
    app.i18n.t(key, params);

  let filter: Filter = "todo";
  // The open file first: that is what the author is checking, and a count
  // over the whole paper says little about how far this file is.
  let scope: Scope = "file";
  /** A file whose "remove the marks" was clicked once, waiting for the second. */
  let confirming: string | null = null;
  let query = "";
  /** The selected mark, by identity of file and start offset when last read. */
  let selected: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Highlights already found, by key. */
  const highlights = new Map<string, ZoteroHighlight>();
  let destroyed = false;
  /** The rows last read, so typing in the search box needs no new read. */
  let rows: Row[] = [];
  /** Guards against an older read finishing after a newer one. */
  let generation = 0;

  const root = el("div", "yaz-ai");
  const head = el("div", "yaz-ai-head");
  const summary = el("div", "yaz-ai-summary");
  const body = el("div", "yaz-ai-body");
  const guide = el("div");
  root.append(head, summary, body, guide);
  container.append(root);

  const idOf = (mark: PaperMark) => `${mark.file ?? ""}#${mark.from}`;

  /**
   * A highlight by key. Found ones are kept; a key the library did not have is
   * asked again on the next read, because the copy may have been refreshed.
   */
  async function highlightOf(key: string): Promise<ZoteroHighlight | null> {
    const known = highlights.get(key);
    if (known) return known;
    try {
      const found = await app.zotero.highlight(key);
      if (found) highlights.set(key, found);
      return found;
    } catch {
      return null;
    }
  }

  function button(
    labelKey: string,
    onclick: () => void | Promise<void>,
    className = "yaz-ai-button",
  ): HTMLButtonElement {
    const node = el("button", className, t(labelKey));
    node.type = "button";
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      void onclick();
    });
    return node;
  }

  function select<T extends string>(
    labelKey: string,
    options: readonly T[],
    current: () => T,
    messageKey: (option: T) => string,
    onchange: (value: T) => void,
  ): HTMLSelectElement {
    const node = el("select", "yaz-ai-filter");
    node.setAttribute("aria-label", t(labelKey));
    for (const option of options) {
      const item = el("option", "", t(messageKey(option)));
      item.value = option;
      item.selected = option === current();
      node.append(item);
    }
    node.addEventListener("change", () => onchange(node.value as T));
    return node;
  }

  // The controls are built once, so the search box keeps focus while typing.
  function buildHead(): void {
    const search = el("input", "yaz-ai-search");
    search.type = "search";
    search.placeholder = t("ai-search-placeholder");
    search.setAttribute("aria-label", t("ai-search-placeholder"));
    search.addEventListener("input", () => {
      query = search.value;
      drawList();
    });
    head.append(
      select(
        "ai-scope-label",
        ["paper", "file"] as const,
        () => scope,
        (option) => `ai-scope-${option}`,
        (value) => {
          scope = value;
          void writing.updateSettings({ scope: value });
          drawSummary();
          drawList();
        },
      ),
      select(
        "ai-filter-label",
        FILTERS,
        () => filter,
        (option) => `ai-filter-${option}`,
        (value) => {
          filter = value;
          drawList();
        },
      ),
      search,
      button("ai-action-previous", () => step(-1)),
      button("ai-action-next", () => step(1)),
    );
  }

  /** Whether a row is in the chosen scope, whatever the filter says. */
  function inScope(row: Row): boolean {
    if (scope === "paper") return true;
    if (!row.mark.inEditor) return false;
    // Joined, the editor holds every file at once, and "this file" is the
    // one the cursor is in.
    return here === undefined || row.mark.file === here;
  }

  /**
   * The file the cursor is in while the document is edited joined;
   * `undefined` when the editor holds one file and that is the answer.
   *
   * Worked out from the marks, which know their files: the one the cursor is
   * in or last passed. Good to the nearest AI sentence, which is all a list
   * of AI sentences needs.
   */
  let here: string | null | undefined;
  function findHere(): void {
    if (!(app.workspace.isJoined?.() ?? false)) {
      here = undefined;
      return;
    }
    const cursor = app.editor?.getSelection().from ?? 0;
    const inEditor = rows.filter((row) => row.mark.inEditor);
    const passed = inEditor.filter((row) => row.mark.from <= cursor).pop();
    here = (passed ?? inEditor[0])?.mark.file ?? undefined;
  }

  /**
   * Go to the next (or previous) sentence in the list as it is shown: the
   * scope, the filter and the search all count, and so do other files.
   *
   * From the selected row; with none selected, from the cursor. Round and
   * round, saying so when it wraps: a button that silently did nothing at the
   * end of the list read as a button that was broken.
   */
  async function step(direction: 1 | -1): Promise<void> {
    const visible = rows.filter(shown);
    if (visible.length === 0) {
      app.notices.show(rows.some(inScope) ? "ai-notice-none-shown" : "ai-notice-none-here");
      return;
    }
    let at = visible.findIndex((row) => idOf(row.mark) === selected);
    if (at < 0) {
      const cursor = app.editor?.getSelection().from ?? 0;
      const ahead = visible.findIndex(
        (row) => row.mark.inEditor && row.mark.bodyFrom > cursor,
      );
      // So that one step forward lands on the first sentence after the cursor.
      at = direction === 1 ? (ahead < 0 ? visible.length : ahead) - 1 : ahead < 0 ? visible.length : ahead;
    }
    let next = at + direction;
    if (next >= visible.length || next < 0) {
      next = next < 0 ? visible.length - 1 : 0;
      if (visible.length > 1) app.notices.show("ai-notice-wrapped");
    }
    const row = visible[next]!;
    selected = idOf(row.mark);
    const placed = await writing.goTo(row.mark);
    if (!placed) app.notices.show("ai-notice-mark-moved");
    await refresh();
    body.querySelector('[aria-expanded="true"]')?.scrollIntoView({ block: "nearest" });
  }

  function shown(row: Row): boolean {
    if (!inScope(row)) return false;
    switch (filter) {
      case "todo":
        if (row.status === "proofed") return false;
        break;
      case "edited":
        if (row.status !== "edited") return false;
        break;
      case "weak":
        if (row.support !== "partial" && row.support !== "none") return false;
        break;
      case "missing":
        if (row.mark.keys.length > 0 && row.found.every(Boolean)) return false;
        break;
      case "proofed":
        if (row.status !== "proofed") return false;
        break;
      default:
        break;
    }
    if (!query.trim()) return true;
    const needle = normalise(query).toLowerCase();
    const haystack = [
      row.mark.body,
      row.mark.file ?? "",
      row.mark.section ?? "",
      row.mark.cites.join(" "),
      row.mark.keys.join(" "),
      ...row.found.flatMap((found) => [found?.text ?? "", found?.comment ?? ""]),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  }

  function badge(kind: string, text: string): HTMLElement {
    return el("span", `yaz-ai-badge yaz-ai-badge-${kind}`, text);
  }

  function drawSummary(): void {
    // Counted over what was chosen: "7 of 12" is this file's while this file
    // is listed, and the paper's while the paper is.
    const scoped = rows.filter(inScope);
    const count = (test: (row: Row) => boolean) => scoped.filter(test).length;
    const total = scoped.length;
    const proofed = count((row) => row.status === "proofed");
    const fresh = el("div", "yaz-ai-summary-inner");
    const bar = el("div", "yaz-ai-bar");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(total));
    bar.setAttribute("aria-valuenow", String(proofed));
    const fill = el("div", "yaz-ai-bar-fill");
    fill.style.inlineSize = total ? `${(100 * proofed) / total}%` : "0";
    bar.append(fill);
    fresh.append(
      el("span", "yaz-ai-progress", t("ai-progress", { proofed, total })),
      bar,
    );
    const chips = el("div", "yaz-ai-chips");
    const chip = (kind: string, key: string, n: number, target: Filter) => {
      if (!n) return;
      const node = el("button", `yaz-ai-chip yaz-ai-badge-${kind}`, t(key, { count: n }));
      node.type = "button";
      node.addEventListener("click", () => {
        filter = target;
        const choose = head.querySelectorAll("select")[1];
        if (choose) choose.value = target;
        drawList();
      });
      chips.append(node);
    };
    chip("open", "ai-count-open", count((row) => row.status === "open"), "todo");
    chip("edited", "ai-count-edited", count((row) => row.status === "edited"), "edited");
    chip(
      "partial",
      "ai-count-weak",
      count((row) => row.status !== "proofed" && (row.support === "partial" || row.support === "none")),
      "weak",
    );
    chip(
      "missing",
      "ai-count-missing",
      count((row) => row.mark.keys.length === 0 || !row.found.every(Boolean)),
      "missing",
    );
    fresh.append(chips);

    // A file with nothing left to check can lose its marks (ADR-0043).
    const files = new Map<string, Row[]>();
    for (const row of scoped) {
      const key = row.mark.file ?? "";
      files.set(key, [...(files.get(key) ?? []), row]);
    }
    for (const [file, list] of files) {
      if (list.some((row) => row.status !== "proofed")) continue;
      const done = el("div", "yaz-ai-done");
      done.append(
        el(
          "span",
          "yaz-ai-note",
          t(confirming === file ? "ai-finalise-confirm" : "ai-finalise-ready", {
            file: file || t("ai-file-unknown"),
            count: list.length,
          }),
        ),
      );
      if (confirming === file) {
        done.append(
          button(
            "ai-finalise-yes",
            async () => {
              confirming = null;
              await writing.finalise(file || null);
            },
            "yaz-ai-button yaz-ai-primary",
          ),
          button("ai-finalise-no", () => {
            confirming = null;
            drawSummary();
          }),
        );
      } else {
        done.append(
          button("ai-finalise", () => {
            confirming = file;
            drawSummary();
          }),
        );
      }
      fresh.append(done);
    }
    summary.replaceChildren(fresh);
  }

  function renderDiff(original: string, text: string): HTMLElement {
    const diff = el("p", "yaz-ai-diff");
    for (const part of wordDiff(original, text)) {
      diff.append(
        el(
          part.kind === "same" ? "span" : part.kind === "removed" ? "del" : "ins",
          "",
          `${part.text} `,
        ),
      );
    }
    return diff;
  }

  async function renderDetail(row: Row, into: HTMLElement): Promise<void> {
    const { mark, status } = row;
    const detail = el("div", "yaz-ai-detail");
    // The sentence itself is not repeated here: it is selected in the source,
    // which is where it is read and where it is changed.
    const original = await writing.original(mark);
    if (status === "edited" && original) {
      const changes = el("details", "yaz-ai-changes");
      changes.append(el("summary", "yaz-ai-label", t("ai-detail-your-edit")));
      changes.append(renderDiff(original, mark.body));
      detail.append(changes);
    }
    if (mark.keys.length === 0) {
      detail.append(el("p", "yaz-ai-note", t("ai-detail-no-highlight")));
    }
    mark.keys.forEach((key, index) => {
      const found = row.found[index] ?? null;
      const passage = el("div", "yaz-ai-passage");
      if (!found) {
        passage.append(el("p", "yaz-ai-note", t("ai-detail-highlight-missing", { key })));
        detail.append(passage);
        return;
      }
      const label = el(
        "p",
        "yaz-ai-label",
        t("ai-detail-highlight", {
          source: found.citationKey ?? key,
          page: found.page ?? "?",
        }),
      );
      const level = supportOf(found.comment);
      if (level) label.append(" ", badge(level, t(`ai-support-${level}`)));
      passage.append(label);
      if (found.text) passage.append(el("blockquote", "", found.text));
      if (found.comment) {
        const { claim, use } = splitComment(found.comment);
        passage.append(el("p", "yaz-ai-comment", t("ai-detail-claim", { claim })));
        if (use) passage.append(el("p", "yaz-ai-use", t("ai-detail-use", { use })));
      }
      detail.append(passage);
    });
    const actions = el("div", "yaz-ai-actions");
    actions.append(
      button("ai-action-go", async () => {
        if (!(await writing.goTo(mark))) app.notices.show("ai-notice-mark-moved");
      }),
    );
    if (mark.keys.length) {
      actions.append(button("ai-action-show", () => writing.showHighlight(mark)));
    }
    if (mark.kind === "ai") {
      actions.append(
        button("ai-action-proof", () => writing.proof(mark), "yaz-ai-button yaz-ai-primary"),
        button("ai-action-reject", () => writing.reject(mark), "yaz-ai-button yaz-ai-danger"),
      );
    }
    detail.append(actions);
    into.append(detail);
  }

  /** Draw the list from the rows already read: filters and search are instant. */
  function drawList(): void {
    if (destroyed) return;
    const fresh = el("div", "yaz-ai-inner");
    if (!app.project && !app.editor) {
      fresh.append(el("p", "yaz-ai-empty", t("ai-no-document")));
      body.replaceChildren(fresh);
      return;
    }
    const visible = rows.filter(shown);
    if (rows.length === 0) fresh.append(el("p", "yaz-ai-empty", t("ai-empty")));
    else if (!rows.some(inScope)) {
      // The open file has none, the paper does: say so and offer the way.
      const none = el("p", "yaz-ai-empty", t("ai-none-in-file"));
      none.append(
        " ",
        button("ai-scope-paper", () => {
          scope = "paper";
          const choose = head.querySelectorAll("select")[0];
          if (choose) choose.value = "paper";
          void writing.updateSettings({ scope });
          drawSummary();
          drawList();
        }),
      );
      fresh.append(none);
    } else if (visible.length === 0) fresh.append(el("p", "yaz-ai-empty", t("ai-all-done")));

    let lastFile: string | null | undefined;
    let lastSection: string | null | undefined;
    let list: HTMLUListElement | null = null;
    const pending: Promise<void>[] = [];
    for (const row of visible) {
      const { mark, status } = row;
      if (mark.file !== lastFile) {
        lastFile = mark.file;
        lastSection = undefined;
        const left = visible.filter((r) => r.mark.file === mark.file && r.status !== "proofed").length;
        const heading = el("h3", "yaz-ai-file", mark.file ?? t("ai-file-unknown"));
        heading.append(" ", el("span", "yaz-ai-file-count", left ? t("ai-file-open", { count: left }) : t("ai-file-done")));
        fresh.append(heading);
      }
      if (mark.section !== lastSection) {
        lastSection = mark.section;
        fresh.append(el("h4", "yaz-ai-section", mark.section ?? t("ai-section-none")));
        list = null;
      }
      if (!list) {
        list = el("ul", "yaz-ai-list");
        fresh.append(list);
      }
      const item = el("li", `yaz-ai-item yaz-ai-${status}`);
      const line = el("button", "yaz-ai-row");
      line.type = "button";
      const meta = el("span", "yaz-ai-meta");
      if (row.support) meta.append(badge(row.support, t(`ai-support-${row.support}`)));
      if (mark.keys.length === 0 || !row.found.every(Boolean)) {
        meta.append(badge("missing", t("ai-support-missing")));
      }
      meta.append(el("span", `yaz-ai-status yaz-ai-status-${status}`, t(`ai-status-${status}`)));
      const text = el("span", "yaz-ai-text");
      text.append(el("span", "yaz-ai-excerpt", opening(mark.body)));
      if (mark.cites.length) text.append(el("span", "yaz-ai-cites", mark.cites.join(", ")));
      line.append(el("span", "yaz-ai-line", t("ai-line", { line: mark.line })), text, meta);
      const id = idOf(mark);
      line.setAttribute("aria-expanded", String(selected === id));
      line.addEventListener("click", () => {
        selected = selected === id ? null : id;
        // Selected in the source, in whichever file it is: the tab says what
        // to do with a sentence, the editor shows which one.
        if (selected) void writing.goTo(mark).then(() => void refresh());
        drawList();
      });
      item.append(line);
      if (selected === id) pending.push(renderDetail(row, item));
      list.append(item);
    }
    void Promise.all(pending).then(() => {
      if (!destroyed) body.replaceChildren(fresh);
    });
  }

  async function drawGuide(): Promise<void> {
    const settings = await writing.settings();
    const box = el("details", "yaz-ai-guide");
    if (settings.proposedGuide) box.open = true;
    box.append(el("summary", "", t("ai-guide-title")));

    if (settings.proposedGuide) {
      const proposal = el("div", "yaz-ai-proposal");
      proposal.append(el("p", "yaz-ai-note", t("ai-guide-proposed")));
      proposal.append(el("pre", "yaz-ai-guide-text", settings.proposedGuide.text));
      const actions = el("div", "yaz-ai-actions");
      actions.append(
        button(
          "ai-guide-accept",
          () =>
            writing.updateSettings({
              styleGuide: settings.proposedGuide?.text ?? "",
              proposedGuide: null,
            }),
          "yaz-ai-button yaz-ai-primary",
        ),
        button("ai-guide-dismiss", () => writing.updateSettings({ proposedGuide: null })),
      );
      proposal.append(actions);
      box.append(proposal);
    }

    box.append(el("p", "yaz-ai-note", t("ai-guide-explain")));
    const area = el("textarea", "yaz-ai-guide-edit");
    area.value = settings.styleGuide;
    area.placeholder = t("ai-guide-placeholder");
    area.rows = 6;
    area.addEventListener("change", () => {
      void writing.updateSettings({ styleGuide: area.value });
    });
    box.append(area);

    const commit = el("label", "yaz-ai-check");
    const toggle = el("input");
    toggle.type = "checkbox";
    toggle.checked = settings.commitOnProof;
    toggle.addEventListener("change", () => {
      void writing.updateSettings({ commitOnProof: toggle.checked });
    });
    commit.append(toggle, el("span", "", t("ai-setting-commit")));
    box.append(commit);

    const lessons = await writing.lessons(1000);
    box.append(
      el(
        "p",
        "yaz-ai-note",
        t("ai-guide-learned", {
          decided: lessons.decided,
          rewritten: lessons.rewritten.length,
          rejected: lessons.rejected.length,
        }),
      ),
    );
    if (!destroyed) guide.replaceChildren(box);
  }

  /** Read the paper again, then draw. */
  async function refresh(): Promise<void> {
    if (destroyed) return;
    const mine = ++generation;
    let marks: PaperMark[] = [];
    try {
      marks = await writing.paper();
    } catch {
      marks = [];
    }
    const entries: Entry[] = await writing.entries();
    const next: Row[] = await Promise.all(
      marks.map(async (mark) => {
        const found = await Promise.all(mark.keys.map(highlightOf));
        return {
          mark,
          status: writing.statusOf(mark, entries),
          found,
          support: weakest(found.map((h) => supportOf(h?.comment))),
        };
      }),
    );
    if (destroyed || mine !== generation) return;
    rows = next;
    findHere();
    drawSummary();
    drawList();
  }

  function later(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void refresh();
    }, SETTLE_MS);
  }

  // The cursor moves between files without the text changing, and nothing
  // tells a view so. Coming to the tab is when the answer is needed.
  root.addEventListener("pointerenter", () => {
    const before = here;
    findHere();
    if (here === before) return;
    drawSummary();
    drawList();
  });
  buildHead();
  void writing.settings().then((settings) => {
    if (settings.scope === scope) return;
    scope = settings.scope;
    const choose = head.querySelectorAll("select")[0];
    if (choose) choose.value = scope;
    drawSummary();
    drawList();
  });
  const unsubscribe = writing.onChange(() => {
    void refresh();
    void drawGuide();
  });
  void refresh();
  void drawGuide();

  return {
    update: later,
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      root.remove();
    },
  };
}
