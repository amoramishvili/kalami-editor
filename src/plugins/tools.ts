import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { Editor } from "../core/editor.js";
import type { KalamiPlugin } from "../types.js";
import { h } from "../ui/ui.js";

export const placeholder: KalamiPlugin = {
  name: "placeholder",
  proseMirror: ({ editor }) => [new Plugin({
    props: {
      decorations(state) {
        const text = editor.options.placeholder;
        if (!text || !editor.isEmpty()) return null;
        return DecorationSet.create(state.doc, [
          Decoration.node(0, state.doc.firstChild!.nodeSize, { class: "kal-placeholder", "data-placeholder": text }),
        ]);
      },
    },
  })],
  styles: `.kal-content .kal-placeholder::before { content: attr(data-placeholder); float: inline-start; height: 0; color: var(--kal-muted); pointer-events: none }`,
};

/** One tag per line for blocks. Whitespace between blocks has no meaning, so nothing changes on the way back. */
const pretty = (html: string) =>
  html.replace(/(<\/(?:p|h[1-6]|ul|ol|li|blockquote|pre|table|tbody|tr|td|th|div|figure)>|<(?:ul|ol|table|tbody|tr|blockquote)(?: [^>]*)?>|<hr>)(?=<)/g, "$1\n");

/** Shows the document as text to edit, in place of the visual view. */
export function sourceView(options: {
  name: string; icon: string; read(editor: Editor): string; write(editor: Editor, text: string): void;
}): Pick<KalamiPlugin, "setup" | "commands" | "toolbar" | "styles"> {
  const { name } = options;
  const service = `view:${name}`;
  return {
    setup({ editor, provide, on }) {
      let area: HTMLTextAreaElement | null = null;
      const toggle = () => {
        if (area) {
          area.remove();
          area = null;
          editor.view.dom.style.display = "";
          editor.ui.lock(null);
          editor.focus();
          return;
        }
        area = h("textarea", { class: "kal-source", spellcheck: "false", "aria-label": editor.t(name) });
        area.value = options.read(editor);
        area.readOnly = !editor.editable;
        // Applied as you type, so that getHTML() and forms are never behind.
        area.addEventListener("input", () => options.write(editor, area!.value));
        editor.view.dom.style.display = "none";
        editor.ui.content.append(area);
        editor.ui.lock(name);
        area.setSelectionRange(0, 0);
        area.focus();
      };
      provide(service, { toggle, isOpen: () => !!area });
      // Adding or removing plugins may change what the document can hold.
      on("plugins", () => area && toggle());
      return () => area && toggle();
    },
    commands: ({ editor }) => ({
      [name]: () => (_state, dispatch) => {
        if (dispatch) editor.service(service).toggle();
        return true;
      },
    }),
    toolbar: {
      [name]: { label: name, icon: options.icon, group: "tools", command: name, isActive: ({ editor }) => !!editor.service(service)?.isOpen() },
    },
    styles: `.kal-source { flex: 1; width: 100%; min-height: var(--kal-min-height); padding: 14px 18px; border: 0; outline: none; resize: vertical;
  background: var(--kal-bg); color: var(--kal-text); font: 14px/1.6 ui-monospace, Menlo, Consolas, monospace; tab-size: 2 }`,
  };
}

export const source: KalamiPlugin = {
  name: "source",
  ...sourceView({
    name: "source", icon: "source",
    read: (editor) => pretty(editor.getHTML()),
    write: (editor, text) => void editor.setHTML(text),
  }),
};

export const fullscreen: KalamiPlugin = {
  name: "fullscreen",
  setup({ editor }) {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && editor.dom.classList.contains("kal-full")) editor.exec("fullscreen");
    };
    editor.dom.addEventListener("keydown", onKey);
    return () => {
      editor.dom.removeEventListener("keydown", onKey);
      editor.dom.classList.remove("kal-full");
    };
  },
  commands: ({ editor }) => ({
    fullscreen: () => (state, dispatch) => {
      if (dispatch) {
        editor.dom.classList.toggle("kal-full");
        dispatch(state.tr);
      }
      return true;
    },
  }),
  toolbar: {
    fullscreen: { label: "fullscreen", icon: "fullscreen", group: "tools", command: "fullscreen", isActive: ({ editor }) => editor.dom.classList.contains("kal-full") },
  },
  styles: `.kal.kal-full { position: fixed; inset: 0; z-index: 9999; border: 0; border-radius: 0; --kal-max-height: none }`,
};

export const wordCount: KalamiPlugin = {
  name: "wordCount",
  setup({ editor, mount, on, t }) {
    const el = h("span", { class: "kal-count" });
    const update = () => {
      const text = editor.getText();
      const words = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
      el.textContent = `${t("words")}: ${words} · ${t("characters")}: ${[...text.replace(/\n/g, "")].length}`;
    };
    mount("bottom", el);
    on("transaction", (tr) => tr.docChanged && update());
    on("plugins", update);
    update();
  },
};
