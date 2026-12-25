import { AllSelection, TextSelection } from "prosemirror-state";
import type { KalamiPlugin } from "../types.js";

/** The least a document needs. Always installed. */
export const base: KalamiPlugin = {
  name: "base",
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      content: "inline*",
      group: "block",
      parseDOM: [{ tag: "p" }],
      toDOM: () => ["p", 0],
    },
    text: { group: "inline" },
    hardBreak: {
      inline: true,
      group: "inline",
      selectable: false,
      linebreakReplacement: true,
      leafText: () => "\n",
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
  },
  commands: {
    insertBreak: () => (state, dispatch) => {
      dispatch?.(state.tr.replaceSelectionWith(state.schema.nodes.hardBreak.create()).scrollIntoView());
      return true;
    },
    /** Selects the text rather than the document node, so that block commands see where they are. */
    selectAll: () => (state, dispatch) => {
      const start = TextSelection.atStart(state.doc);
      const end = TextSelection.atEnd(state.doc);
      const whole = start.from === start.$from.depth && end.to === state.doc.content.size - end.$to.depth;
      const text = start instanceof TextSelection && end instanceof TextSelection && whole;
      dispatch?.(state.tr.setSelection(text ? TextSelection.create(state.doc, start.from, end.to) : new AllSelection(state.doc)));
      return true;
    },
  },
  shortcuts: { "Shift-Enter": "insertBreak", "Mod-a": "selectAll" },
};
