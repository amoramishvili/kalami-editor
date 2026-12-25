import { history as pmHistory, redo, undo } from "prosemirror-history";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { undoInputRule } from "prosemirror-inputrules";
import type { KalamiPlugin, MenuItem } from "../types.js";
import { h } from "../ui/ui.js";
import { setMark, styleMarkSpec, toggleMarkPlugin } from "./helpers.js";

export const history: KalamiPlugin = {
  name: "history",
  commands: { undo: () => undo, redo: () => redo },
  shortcuts: { "Mod-z": "undo", "Mod-y": "redo", "Shift-Mod-z": "redo", Backspace: undoInputRule },
  proseMirror: () => [pmHistory()],
  toolbar: {
    undo: { label: "undo", icon: "undo", group: "history", command: "undo", shortcut: "Mod-z" },
    redo: { label: "redo", icon: "redo", group: "history", command: "redo", shortcut: "Mod-y" },
  },
};

/** Drop indicator, and a cursor for places without text, such as after a table. */
export const cursors: KalamiPlugin = {
  name: "cursors",
  proseMirror: () => [dropCursor({ width: 2, color: "var(--kal-accent)" }), gapCursor()],
};

export const bold = toggleMarkPlugin("bold", {
  icon: "bold", shortcut: "Mod-b", inputRule: /(?:^|\s)\*\*([^*]+)\*\*$/,
  spec: {
    parseDOM: [
      { tag: "strong" },
      // Google Docs wraps everything it copies in <b style="font-weight:normal">.
      { tag: "b", getAttrs: (el) => (/^(normal|400)$/.test(el.style.fontWeight) ? false : null) },
      { style: "font-weight", getAttrs: (v) => (/^(bold(er)?|[6-9]\d\d)$/.test(v) ? null : false) },
    ],
    toDOM: () => ["strong", 0],
  },
});

export const italic = toggleMarkPlugin("italic", {
  icon: "italic", shortcut: "Mod-i", inputRule: /(?:^|\s)\*([^*\s][^*]*)\*$/,
  spec: { parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }], toDOM: () => ["em", 0] },
});

const decoration = (line: string) => ({
  style: "text-decoration", consuming: false, getAttrs: (v: string) => (v.includes(line) ? null : false),
} as const);

export const underline = toggleMarkPlugin("underline", {
  icon: "underline", shortcut: "Mod-u",
  spec: { parseDOM: [{ tag: "u" }, { tag: "ins" }, decoration("underline")], toDOM: () => ["u", 0] },
});

export const strike = toggleMarkPlugin("strike", {
  icon: "strike", shortcut: "Mod-Shift-s", inputRule: /(?:^|\s)~~([^~]+)~~$/,
  spec: { parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }, decoration("line-through")], toDOM: () => ["s", 0] },
});

export const subscript = toggleMarkPlugin("subscript", {
  icon: "subscript",
  spec: { excludes: "subscript superscript", parseDOM: [{ tag: "sub" }], toDOM: () => ["sub", 0] },
});
subscript.requires = ["superscript"];

export const superscript = toggleMarkPlugin("superscript", {
  icon: "superscript",
  spec: { parseDOM: [{ tag: "sup" }], toDOM: () => ["sup", 0] },
});

export const code = toggleMarkPlugin("code", {
  icon: "code", shortcut: "Mod-e", inputRule: /(?:^|\s)`([^`]+)`$/,
  spec: { code: true, parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
});

export const clearFormat: KalamiPlugin = {
  name: "clearFormat",
  commands: {
    clearFormat: () => (state, dispatch) => {
      const { from, to, empty } = state.selection;
      if (!dispatch) return true;
      const { tr } = state;
      // Links are content rather than formatting.
      for (const type of Object.values(state.schema.marks)) {
        if (type.name === "link") continue;
        empty ? tr.removeStoredMark(type) : tr.removeMark(from, to, type);
      }
      dispatch(tr);
      return true;
    },
  },
  shortcuts: { "Mod-\\": "clearFormat" },
  toolbar: { clearFormat: { label: "clearFormat", icon: "clearFormat", group: "inline", command: "clearFormat", shortcut: "Mod-\\" } },
};

const PALETTE = [
  "#000000", "#444746", "#80868b", "#bdc1c6", "#e8eaed", "#ffffff",
  "#b3261e", "#e8710a", "#f9ab00", "#188038", "#1a73e8", "#8430ce",
  "#f28b82", "#fcad70", "#fde293", "#a8dab5", "#aecbfa", "#d7aefb",
];

/** `color({ palette: ["#..."] })` for your own colors. */
export function color(options: { palette?: string[] } = {}): KalamiPlugin {
  const item = (name: "textColor" | "highlight") => ({
    label: name, icon: name, group: "color",
    isEnabled: ({ editor }: { editor: any }) => editor.can(name, "#000000"),
    panel: ({ editor, t }: any, close: () => void) => {
      const pick = (value: string | null) => {
        close();
        editor.exec(name, value);
      };
      const custom = h("input", { type: "color", "aria-label": t("customColor") });
      custom.addEventListener("change", () => pick(custom.value));
      return h("div", { class: "kal-colors" },
        ...(options.palette ?? PALETTE).map((c) => {
          const b = h("button", { type: "button", title: c, "aria-label": c, onClick: () => pick(c) });
          b.style.background = c;
          return b;
        }),
        h("label", {}, custom, t("customColor")),
        h("button", { type: "button", class: "kal-colors-none", onClick: () => pick(null) }, t("noColor")));
    },
  });
  return {
    name: "color",
    marks: { textColor: styleMarkSpec("color"), highlight: styleMarkSpec("background-color") },
    commands: { textColor: setMark("textColor"), highlight: setMark("highlight") },
    toolbar: { textColor: item("textColor"), highlight: item("highlight") },
    styles: `
.kal-colors { display: grid; grid-template-columns: repeat(6, 26px); gap: 5px; padding: 4px }
.kal-colors > button { height: 26px; border: 1px solid var(--kal-border); border-radius: 5px; cursor: pointer }
.kal-colors > label, .kal-colors > .kal-colors-none { grid-column: 1 / -1 }
.kal-colors > label { display: flex; align-items: center; gap: 8px; cursor: pointer }
.kal-colors input { width: 26px; height: 26px; padding: 0; border: 0; background: none }
.kal-colors > .kal-colors-none { background: none; height: 32px }`,
  };
}

const FONTS: [string, string][] = [
  ["Arial", "Arial, sans-serif"], ["Georgia", "Georgia, serif"], ["Tahoma", "Tahoma, sans-serif"],
  ["Times New Roman", "'Times New Roman', serif"], ["Verdana", "Verdana, sans-serif"], ["Courier New", "'Courier New', monospace"],
];

/** `font({ families: [["BPG Arial", "'BPG Arial', sans-serif"]], sizes: ["14px"] })` */
export function font(options: { families?: [label: string, css: string][]; sizes?: string[] } = {}): KalamiPlugin {
  const families = options.families ?? FONTS;
  const sizes = options.sizes ?? ["12px", "14px", "16px", "18px", "20px", "24px", "32px", "48px"];
  const first = (css: string) => css.split(",")[0].replace(/["']/g, "").trim();
  const reset = (name: string): MenuItem => ({
    label: "default", command: [name, null], isActive: ({ editor }) => !editor.isActive(name),
  });
  return {
    name: "font",
    marks: { fontFamily: styleMarkSpec("font-family"), fontSize: styleMarkSpec("font-size") },
    commands: { fontFamily: setMark("fontFamily"), fontSize: setMark("fontSize") },
    toolbar: {
      fontFamily: {
        label: "fontFamily", group: "font",
        text: ({ editor, t }) => first(editor.getAttributes("fontFamily")?.value ?? "") || t("fontFamily"),
        isEnabled: ({ editor }) => editor.can("fontFamily", "x"),
        menu: () => [reset("fontFamily"), ...families.map(([label, css]): MenuItem => ({
          label, style: `font-family: ${css}`, command: ["fontFamily", css],
          isActive: ({ editor }) => first(editor.getAttributes("fontFamily")?.value ?? "") === first(css),
        }))],
      },
      fontSize: {
        label: "fontSize", group: "font",
        text: ({ editor, t }) => editor.getAttributes("fontSize")?.value ?? t("fontSize"),
        isEnabled: ({ editor }) => editor.can("fontSize", "x"),
        menu: () => [reset("fontSize"), ...sizes.map((size): MenuItem => ({
          label: size, command: ["fontSize", size], isActive: ({ editor }) => editor.isActive("fontSize", { value: size }),
        }))],
      },
    },
  };
}
