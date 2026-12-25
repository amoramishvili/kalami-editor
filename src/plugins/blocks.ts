import { lift, setBlockType, wrapIn } from "prosemirror-commands";
import { InputRule, textblockTypeInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { TextSelection } from "prosemirror-state";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import type { Command, KalamiPlugin, MenuItem } from "../types.js";

/** Changes the block type but keeps attributes both types have, such as the alignment. */
const setBlock = (name: string, attrs: Record<string, unknown> = {}): Command => (state, dispatch) => {
  const type = state.schema.nodes[name];
  if (!setBlockType(type, attrs)(state)) return false;
  if (dispatch) {
    const { tr } = state;
    for (const { $from, $to } of state.selection.ranges) {
      tr.setBlockType($from.pos, $to.pos, type, (old) => ({
        ...Object.fromEntries(Object.entries(old.attrs).filter(([k]) => k in (type.spec.attrs ?? {}))),
        ...attrs,
      }));
    }
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export function heading(options: { levels?: number[] } = {}): KalamiPlugin {
  const levels = options.levels ?? [1, 2, 3, 4];
  return {
    name: "heading",
    nodes: {
      heading: {
        attrs: { level: { default: levels[0] } },
        content: "inline*",
        group: "block",
        defining: true,
        // Levels that are switched off come in as the nearest one that is on.
        parseDOM: [1, 2, 3, 4, 5, 6].map((n) => ({
          tag: `h${n}`,
          attrs: { level: levels.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a)) },
        })),
        toDOM: (node) => [`h${node.attrs.level}`, 0],
      },
    },
    commands: {
      paragraph: () => setBlock("paragraph"),
      heading: (level: number) => setBlock("heading", { level }),
    },
    shortcuts: {
      "Mod-Alt-0": "paragraph",
      ...Object.fromEntries(levels.map((l) => [`Mod-Alt-${l}`, ["heading", l] as [string, number]])),
    },
    inputRules: ({ schema }) => levels.map((level) =>
      textblockTypeInputRule(new RegExp(`^#{${level}}\\s$`), schema.nodes.heading, { level })),
    toolbar: {
      blockType: {
        label: "blockType", group: "block",
        text: ({ editor, t }) => {
          const level = editor.getAttributes("heading")?.level;
          return level ? `${t("heading")} ${level}` : t("paragraph");
        },
        isEnabled: ({ editor }) => editor.can("paragraph") || editor.can("heading", levels[0]) || editor.isActive("paragraph"),
        menu: ({ t }): MenuItem[] => [
          { label: "paragraph", command: "paragraph", isActive: ({ editor }) => editor.isActive("paragraph"), isEnabled: () => true },
          ...levels.map((level): MenuItem => ({
            label: `${t("heading")} ${level}`,
            style: `font-weight: 700; font-size: ${Math.max(1, 1.6 - level * 0.15)}em`,
            command: ["heading", level],
            isEnabled: () => true,
            isActive: ({ editor }) => editor.isActive("heading", { level }),
          })),
        ],
      },
    },
  };
}

export const blockquote: KalamiPlugin = {
  name: "blockquote",
  nodes: {
    blockquote: { content: "block+", group: "block", defining: true, parseDOM: [{ tag: "blockquote" }], toDOM: () => ["blockquote", 0] },
  },
  commands: {
    blockquote: () => (state, dispatch, view) => {
      const { $from } = state.selection;
      for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "blockquote") return lift(state, dispatch, view);
      return wrapIn(state.schema.nodes.blockquote)(state, dispatch, view);
    },
  },
  shortcuts: { "Mod-Shift-9": "blockquote" },
  inputRules: ({ schema }) => [wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote)],
  toolbar: {
    blockquote: { label: "blockquote", icon: "blockquote", group: "block", command: "blockquote", isActive: ({ editor }) => editor.isActive("blockquote") },
  },
};

export const codeBlock: KalamiPlugin = {
  name: "codeBlock",
  nodes: {
    codeBlock: {
      attrs: { language: { default: null } },
      content: "text*",
      marks: "",
      group: "block",
      code: true,
      defining: true,
      parseDOM: [{
        tag: "pre",
        preserveWhitespace: "full",
        getAttrs: (el) => ({ language: /language-([\w+#-]+)/.exec(el.querySelector("code")?.className ?? "")?.[1] ?? null }),
      }],
      toDOM: ({ attrs }) => ["pre", ["code", attrs.language ? { class: `language-${attrs.language}` } : {}, 0]],
    },
  },
  commands: {
    codeBlock: (language: string | null = null) => (state, dispatch) => {
      const { codeBlock, paragraph } = state.schema.nodes;
      const on = state.selection.$from.parent.type === codeBlock;
      return (on ? setBlockType(paragraph) : setBlockType(codeBlock, { language }))(state, dispatch);
    },
  },
  inputRules: ({ schema }) => [textblockTypeInputRule(/^```([\w+#-]*)\s$/, schema.nodes.codeBlock, (m) => ({ language: m[1] || null }))],
  toolbar: {
    codeBlock: { label: "codeBlock", icon: "codeBlock", group: "block", command: "codeBlock", isActive: ({ editor }) => editor.isActive("codeBlock") },
  },
};

export const horizontalRule: KalamiPlugin = {
  name: "horizontalRule",
  nodes: { horizontalRule: { group: "block", parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] } },
  commands: {
    horizontalRule: () => (state, dispatch) => {
      const { horizontalRule, paragraph } = state.schema.nodes;
      if (dispatch) {
        const tr = state.tr.replaceSelectionWith(horizontalRule.create());
        // Leaves somewhere to go on typing.
        const after = tr.mapping.map(state.selection.to);
        if (after >= tr.doc.content.size) tr.insert(tr.doc.content.size, paragraph.create());
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(after, tr.doc.content.size))));
        dispatch(tr.scrollIntoView());
      }
      return true;
    },
  },
  inputRules: ({ schema }) => [new InputRule(/^---$/, (state, _match, start, end) => {
    const $start = state.doc.resolve(start);
    if ($start.parent.type !== schema.nodes.paragraph || end !== $start.end()) return null;
    const index = $start.index(-1);
    if (!$start.node(-1).canReplaceWith(index, index, schema.nodes.horizontalRule)) return null;
    return state.tr.delete(start, end).insert($start.before(), schema.nodes.horizontalRule.create());
  })],
  toolbar: { horizontalRule: { label: "horizontalRule", icon: "horizontalRule", group: "insert", command: "horizontalRule" } },
};

const ALIGNABLE = ["paragraph", "heading"];
const ALIGNMENTS = ["left", "center", "right", "justify"];

/** Adds an attribute to blocks that other plugins define. */
export const align: KalamiPlugin = {
  name: "align",
  attributes: [{
    types: ALIGNABLE,
    attrs: {
      align: {
        parse: (el) => {
          const value = el.style.textAlign || el.getAttribute("align")?.toLowerCase();
          return value && ALIGNMENTS.includes(value) ? value : null;
        },
        render: (value) => (ALIGNMENTS.includes(value) ? { style: `text-align: ${value}` } : null),
      },
    },
  }],
  commands: {
    align: (value: string | null) => (state, dispatch) => {
      const { tr } = state;
      let found = false;
      for (const { $from, $to } of state.selection.ranges) {
        state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
          if (!ALIGNABLE.includes(node.type.name)) return;
          found = true;
          tr.setNodeAttribute(pos, "align", value);
        });
      }
      if (found) dispatch?.(tr);
      return found;
    },
  },
  shortcuts: { "Mod-Shift-l": ["align", null], "Mod-Shift-e": ["align", "center"], "Mod-Shift-r": ["align", "right"], "Mod-Shift-j": ["align", "justify"] },
  toolbar: Object.fromEntries(ALIGNMENTS.map((value) => {
    const name = `align${value[0].toUpperCase()}${value.slice(1)}`;
    // Left is what blocks have without the attribute.
    const stored = value === "left" ? null : value;
    return [name, {
      label: name, icon: name, group: "align", command: ["align", stored],
      isActive: ({ editor }) => {
        const attrs = editor.getAttributes("heading") ?? editor.getAttributes("paragraph");
        return !!attrs && (attrs.align ?? "left") === value;
      },
    }];
  })),
};

const LISTS = ["bulletList", "orderedList"];

/** Wraps in a list, takes out of it, or turns one kind into the other. */
const toggleList = (name: string): Command => (state, dispatch, view) => {
  const { nodes } = state.schema;
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (!LISTS.includes(node.type.name)) continue;
    if (node.type.name === name) return liftListItem(nodes.listItem)(state, dispatch, view);
    dispatch?.(state.tr.setNodeMarkup($from.before(d), nodes[name]));
    return true;
  }
  return wrapInList(nodes[name])(state, dispatch);
};

const item = (cmd: (type: any) => Command) => (): Command => (state, dispatch, view) =>
  cmd(state.schema.nodes.listItem)(state, dispatch, view);

const listButton = (name: "bulletList" | "orderedList") => ({
  label: name, icon: name, group: "list", command: name,
  isActive: ({ editor }: { editor: any }) => {
    const { $from } = editor.view.state.selection;
    for (let d = $from.depth; d > 0; d--) if (LISTS.includes($from.node(d).type.name)) return $from.node(d).type.name === name;
    return false;
  },
});

export const lists: KalamiPlugin = {
  name: "lists",
  nodes: {
    bulletList: { content: "listItem+", group: "block", parseDOM: [{ tag: "ul" }], toDOM: () => ["ul", 0] },
    orderedList: {
      attrs: { start: { default: 1 } },
      content: "listItem+",
      group: "block",
      parseDOM: [{ tag: "ol", getAttrs: (el) => ({ start: parseInt(el.getAttribute("start") ?? "", 10) || 1 }) }],
      toDOM: ({ attrs }) => ["ol", attrs.start === 1 ? {} : { start: attrs.start }, 0],
    },
    listItem: { content: "paragraph block*", defining: true, parseDOM: [{ tag: "li" }], toDOM: () => ["li", 0] },
  },
  commands: {
    bulletList: () => toggleList("bulletList"),
    orderedList: () => toggleList("orderedList"),
    splitListItem: item(splitListItem),
    indent: item(sinkListItem),
    outdent: item(liftListItem),
  },
  shortcuts: { Enter: "splitListItem", Tab: "indent", "Shift-Tab": "outdent", "Mod-Shift-8": "bulletList", "Mod-Shift-7": "orderedList" },
  inputRules: ({ schema }) => [
    wrappingInputRule(/^\s*([-+*])\s$/, schema.nodes.bulletList),
    wrappingInputRule(/^(\d+)[.)]\s$/, schema.nodes.orderedList, (m) => ({ start: +m[1] }), (m, node) => node.childCount + node.attrs.start === +m[1]),
  ],
  html: {
    // <li>text</li> rather than <li><p>text</p></li>.
    output(root) {
      for (const li of root.querySelectorAll("li")) {
        const [p, ...rest] = li.children;
        if (p?.tagName === "P" && !p.attributes.length && rest.every((el) => /^[OU]L$/.test(el.tagName))) p.replaceWith(...p.childNodes);
      }
    },
  },
  toolbar: {
    bulletList: listButton("bulletList"),
    orderedList: listButton("orderedList"),
    outdent: { label: "outdent", icon: "outdent", group: "list", command: "outdent" },
    indent: { label: "indent", icon: "indent", group: "list", command: "indent" },
  },
};

