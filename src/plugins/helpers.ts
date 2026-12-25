import { toggleMark } from "prosemirror-commands";
import { InputRule } from "prosemirror-inputrules";
import type { MarkSpec, MarkType, ResolvedPos } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import type { CommandFactory, KalamiPlugin } from "../types.js";
import { safeCss } from "../core/html.js";

/** Turns `**text**` and the like into marked text. The last group of the pattern is the text to keep. */
export function markInputRule(pattern: RegExp, type: MarkType): InputRule {
  return new InputRule(pattern, (state, match, start, end) => {
    const text = match.at(-1)!;
    const from = start + match[0].lastIndexOf(text);
    const $start = state.doc.resolve(start);
    if (!$start.parent.type.allowsMarkType(type)) return null;
    const { tr } = state;
    // `end` is before the character being typed, which is not in the document yet.
    tr.delete(from + text.length, end);
    tr.delete(start + match[0].indexOf(match[0].trimStart()), from);
    const at = start + match[0].indexOf(match[0].trimStart());
    return tr.addMark(at, at + text.length, type.create()).removeStoredMark(type);
  });
}

/** A mark that toggles, with its command, button, shortcut and typing shorthand. */
export function toggleMarkPlugin(name: string, options: {
  spec: MarkSpec; icon: string; shortcut?: string; group?: string; inputRule?: RegExp;
}): KalamiPlugin {
  return {
    name,
    marks: { [name]: options.spec },
    commands: { [name]: () => (state, dispatch, view) => toggleMark(state.schema.marks[name])(state, dispatch, view) },
    shortcuts: options.shortcut ? { [options.shortcut]: name } : undefined,
    inputRules: options.inputRule ? ({ schema }) => [markInputRule(options.inputRule!, schema.marks[name])] : undefined,
    toolbar: {
      [name]: {
        label: name, icon: options.icon, group: options.group ?? "inline", shortcut: options.shortcut,
        command: name, isActive: ({ editor }) => editor.isActive(name),
      },
    },
  };
}

/** Whether some of the selected text can carry the mark. */
export function canMark(state: EditorState, type: MarkType): boolean {
  const { empty, $from } = state.selection;
  return empty ? $from.parent.inlineContent && $from.parent.type.allowsMarkType(type) : toggleMark(type)(state);
}

/** Command that sets a mark's attributes on the selection, or removes the mark when given a falsy value. */
export function setMark(name: string, attr = "value"): CommandFactory {
  return (value?: unknown) => (state, dispatch) => {
    const type = state.schema.marks[name];
    const { from, to, empty } = state.selection;
    if (!canMark(state, type)) return false;
    if (!dispatch) return true;
    const mark = value ? type.create({ [attr]: value }) : null;
    const { tr } = state;
    if (empty) mark ? tr.addStoredMark(mark) : tr.removeStoredMark(type);
    else mark ? tr.addMark(from, to, mark) : tr.removeMark(from, to, type);
    dispatch(tr);
    return true;
  };
}

/** A mark stored as one CSS property on a span. */
export function styleMarkSpec(property: string): MarkSpec {
  return {
    attrs: { value: {} },
    parseDOM: [{ style: property, getAttrs: (v) => (safeCss(v) ? { value: v } : false) }],
    toDOM: (mark) => ["span", { style: `${property}: ${safeCss(mark.attrs.value) ?? "inherit"}` }, 0],
  };
}

/** The full extent of a mark around a position, such as a whole link. */
export function markRange($pos: ResolvedPos, type: MarkType): { from: number; to: number } | null {
  const { parent } = $pos;
  const mark = type.isInSet($pos.marks()) ?? type.isInSet($pos.nodeAfter?.marks ?? []);
  if (!mark) return null;
  let index = $pos.index();
  if (index === parent.childCount || !mark.isInSet(parent.child(index).marks)) index--;
  if (index < 0) return null;
  let first = index;
  let last = index;
  while (first > 0 && mark.isInSet(parent.child(first - 1).marks)) first--;
  while (last + 1 < parent.childCount && mark.isInSet(parent.child(last + 1).marks)) last++;
  let from = $pos.start();
  for (let i = 0; i < first; i++) from += parent.child(i).nodeSize;
  let to = from;
  for (let i = first; i <= last; i++) to += parent.child(i).nodeSize;
  return { from, to };
}
