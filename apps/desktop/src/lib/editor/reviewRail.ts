/**
 * The review margin: comment and suggestion cards in a column beside the
 * text, each level with the line its mark is on, as in Overleaf (ADR-0040).
 *
 * The column is a sibling of the editor, not part of the document (ADR-0004):
 * the buffer holds the source, and these cards are drawn from the marks in it.
 * A new comment is written in a card in the same column, at the passage it is
 * about, instead of in a box over the window.
 */
import { StateEffect, StateField } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";

import { t } from "../i18n";
import { card, isSuggestion, itemAt, reviewItemsOf, threads } from "./review";
import type { ReviewItem } from "./review";

/** A note being written in the margin. */
export interface Draft {
  from: number;
  to: number;
  /** i18n keys. */
  titleKey: string;
  placeholderKey?: string | undefined;
  /** Called with the text when it is sent; not called when cancelled. */
  onvalue: (value: string) => void;
}

/** Open a draft card, or close it with `null`. */
export const setDraft = StateEffect.define<Draft | null>();

const draftField = StateField.define<Draft | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setDraft)) return effect.value;
    if (!value || !tr.docChanged) return value;
    return {
      ...value,
      from: tr.changes.mapPos(value.from, 1),
      to: tr.changes.mapPos(value.to, -1),
    };
  },
  provide: (field) =>
    EditorView.decorations.from(field, (draft): DecorationSet =>
      draft && draft.to > draft.from
        ? Decoration.set([
            Decoration.mark({ class: "cm-yaz-draft-range" }).range(draft.from, draft.to),
          ])
        : Decoration.none,
    ),
});

/** Below this width the margin would squeeze the text; the cards stay at the caret. */
const NARROW = 720;

/** Whether the margin has room in this editor. */
export function railFits(view: EditorView, host: HTMLElement): boolean {
  const frame = host.parentElement ?? view.dom;
  return frame.clientWidth >= NARROW;
}

interface Placed {
  element: HTMLElement;
  pos: number;
  item: ReviewItem | null;
}

function railPlugin(host: HTMLElement) {
  return ViewPlugin.fromClass(
    class {
      inner: HTMLDivElement;
      placed: Placed[] = [];
      onscroll = () => this.schedule();
      focusDraft = false;
      fits = false;
      /** A rebuild waiting for typing to pause: the cards read the whole text. */
      pending: ReturnType<typeof setTimeout> | undefined;

      constructor(readonly view: EditorView) {
        this.inner = document.createElement("div");
        this.inner.className = "rail-inner";
        host.append(this.inner);
        view.scrollDOM.addEventListener("scroll", this.onscroll, { passive: true });
        this.rebuild();
      }

      update(update: ViewUpdate) {
        const draftChanged =
          update.startState.field(draftField) !== update.state.field(draftField);
        if (draftChanged && update.state.field(draftField)) this.focusDraft = true;
        if (draftChanged) this.rebuild();
        else if (update.docChanged) {
          // Not on every keystroke (ADR-0015): move the cards with the text now,
          // and draw them again once typing pauses.
          for (const entry of this.placed) entry.pos = update.changes.mapPos(entry.pos);
          clearTimeout(this.pending);
          this.pending = setTimeout(() => this.rebuild(), 400);
          this.schedule();
        } else if (update.selectionSet) this.markActive();
        if (update.geometryChanged && railFits(this.view, host) !== this.fits) this.rebuild();
        else if (update.geometryChanged || update.heightChanged || update.viewportChanged)
          this.schedule();
      }

      rebuild() {
        clearTimeout(this.pending);
        const view = this.view;
        const state = view.state;
        const draft = state.field(draftField);
        const fits = railFits(view, host);
        this.fits = fits;
        const items = reviewItemsOf(state);
        const replies = new Set(
          threads(state.doc.toString(), items).flatMap((thread) => thread.replies),
        );
        const shown = fits
          ? items.filter(
              (item) =>
                !replies.has(item) &&
                (isSuggestion(item) || item.kind === "comment" || item.kind === "highlight"),
            )
          : [];
        this.placed = shown.map((item) => {
          const element = card(view, item);
          element.addEventListener("mousedown", (event) => {
            if ((event.target as HTMLElement).closest("button, textarea")) return;
            event.preventDefault();
            view.dispatch({ selection: { anchor: item.from }, scrollIntoView: true });
            view.focus();
          });
          return { element, pos: item.from, item };
        });
        if (draft && fits) {
          this.placed.push({ element: this.draftCard(draft), pos: draft.from, item: null });
        }
        this.inner.replaceChildren(...this.placed.map((entry) => entry.element));
        host.classList.toggle("on", this.placed.length > 0);
        this.markActive();
        this.schedule();
      }

      draftCard(draft: Draft): HTMLElement {
        const view = this.view;
        const element = document.createElement("div");
        element.className = "cm-yaz-review-card draft";
        const head = document.createElement("div");
        head.className = "cm-yaz-review-head";
        head.textContent = t(draft.titleKey);
        const field = document.createElement("textarea");
        field.rows = 3;
        if (draft.placeholderKey) field.placeholder = t(draft.placeholderKey);
        const close = () => {
          view.dispatch({ effects: setDraft.of(null) });
          view.focus();
        };
        const send = () => {
          const value = field.value.trim();
          close();
          if (value) draft.onvalue(value);
        };
        field.addEventListener("keydown", (event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            send();
          } else if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
        });
        const actions = document.createElement("div");
        actions.className = "cm-yaz-review-actions";
        const ok = document.createElement("button");
        ok.type = "button";
        ok.className = "accept";
        ok.textContent = t("review-comment-send");
        ok.addEventListener("click", send);
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = t("dialog-cancel");
        cancel.addEventListener("click", close);
        actions.append(ok, cancel);
        element.append(head, field, actions);
        return element;
      }

      markActive() {
        const head = this.view.state.selection.main.head;
        const active = itemAt(
          this.placed.flatMap((entry) => (entry.item ? [entry.item] : [])),
          head,
        );
        for (const entry of this.placed) {
          entry.element.classList.toggle("active", entry.item !== null && entry.item === active);
        }
      }

      schedule() {
        this.view.requestMeasure({
          key: this,
          read: (view) => {
            const offset =
              view.contentDOM.getBoundingClientRect().top - host.getBoundingClientRect().top;
            return this.placed.map((entry) => ({
              entry,
              want: view.lineBlockAt(Math.min(entry.pos, view.state.doc.length)).top + offset,
              height: entry.element.offsetHeight,
            }));
          },
          write: (measured) => {
            // In order down the page, each below the one before when they would overlap.
            let floor = -Infinity;
            for (const { entry, want, height } of [...measured].sort((a, b) => a.want - b.want)) {
              const top = Math.max(want, floor);
              entry.element.style.transform = `translateY(${top}px)`;
              floor = top + height + 6;
            }
            if (this.focusDraft) {
              this.focusDraft = false;
              this.inner.querySelector<HTMLTextAreaElement>(".draft textarea")?.focus();
            }
          },
        });
      }

      destroy() {
        clearTimeout(this.pending);
        this.view.scrollDOM.removeEventListener("scroll", this.onscroll);
        this.inner.remove();
        host.classList.remove("on");
      }
    },
  );
}

/** The margin, drawn into `host`, and the draft card it can hold. */
export function reviewRail(host: HTMLElement): Extension {
  return [draftField, railPlugin(host)];
}

/** Whether the editor has a draft open. */
export function draftOf(view: EditorView): Draft | null {
  return view.state.field(draftField, false) ?? null;
}
