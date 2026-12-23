/**
 * The places a paper check found, underlined where they are in the text.
 *
 * A check's hits are about words in the paper, and a list beside the text
 * makes somebody look twice: at the list, then for the place. Underlined in
 * the text, with what was found on hover, they are read where they are, the
 * way a spelling mistake is.
 *
 * Only shown, never part of the document: the marks are decorations, moved
 * with the text as it is edited and gone when the check is closed.
 */

import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

export interface CheckMark {
  from: number;
  to: number;
  /** `agent`: not a finding, but text somebody's agent has just written. */
  severity: "error" | "warning" | "info" | "agent";
  /** What was found, shown on hover. */
  message: string;
}

/** Replace the marks shown. */
export const setCheckMarks = StateEffect.define<readonly CheckMark[]>();

const field = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    for (const effect of transaction.effects) {
      if (!effect.is(setCheckMarks)) continue;
      const length = transaction.newDoc.length;
      return Decoration.set(
        effect.value
          .filter((mark) => mark.from < mark.to && mark.to <= length)
          .map((mark) =>
            Decoration.mark({
              class: `cm-check cm-check-${mark.severity}`,
              attributes: { title: mark.message },
            }).range(mark.from, mark.to),
          ),
        true,
      );
    }
    return transaction.docChanged ? marks.map(transaction.changes) : marks;
  },
  provide: (self) => EditorView.decorations.from(self),
});

const theme = EditorView.baseTheme({
  ".cm-check": {
    textDecorationLine: "underline",
    textDecorationStyle: "wavy",
    textDecorationThickness: "1px",
    textUnderlineOffset: "3px",
  },
  ".cm-check-error": { textDecorationColor: "var(--yaz-error)" },
  ".cm-check-warning": { textDecorationColor: "var(--yaz-warning)" },
  ".cm-check-info": { textDecorationColor: "var(--yaz-text-muted)" },
  ".cm-check-agent": {
    textDecorationLine: "none",
    backgroundColor: "color-mix(in srgb, var(--yaz-accent) 22%, transparent)",
    borderRadius: "2px",
  },
});

/** The extension: nothing is marked until `setCheckMarks` says what. */
export function checkMarks(): Extension {
  return [field, theme];
}
