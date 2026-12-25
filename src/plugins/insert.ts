import type { Node } from "prosemirror-model";
import { NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import type { EditorView, NodeView } from "prosemirror-view";
import {
  addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, CellSelection, columnResizing, deleteColumn, deleteRow, deleteTable,
  goToNextCell, isInTable, mergeCells, splitCell, tableEditing, tableNodes, toggleHeaderRow,
} from "prosemirror-tables";
import type { Command, KalamiPlugin, PluginContext } from "../types.js";
import type { Editor } from "../core/editor.js";
import { safeUrl } from "../core/html.js";
import { h } from "../ui/ui.js";
import { canMark, markRange } from "./helpers.js";

// ---- Link ----

/** "example.com" is meant as https://example.com. */
const normalizeUrl = (url: string) => {
  const s = url.trim();
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(s)) return `mailto:${s}`;
  return /^[\p{L}\d-]+(\.[\p{L}\d-]+)*\.\p{L}{2,}(:\d+)?([/?#]|$)/iu.test(s) ? `https://${s}` : s;
};

async function editLink({ editor }: PluginContext, anchor?: HTMLElement) {
  const { state } = editor.view;
  const current = editor.getAttributes("link");
  const needsText = state.selection.empty && !current;
  const values = await editor.ui.form({
    title: "link", anchor,
    fields: [
      { name: "href", label: "linkUrl", type: "url", value: current?.href, placeholder: "https://" },
      ...(needsText ? [{ name: "text", label: "linkText" }] : []),
      { name: "newTab", label: "linkNewTab", type: "checkbox", value: current?.target === "_blank" },
    ],
    validate: (v) => (safeUrl(normalizeUrl(v.href)) === null ? "badUrl" : null),
  });
  if (!values) return;
  if (values.href) editor.exec("setLink", { href: values.href, text: values.text, target: values.newTab ? "_blank" : null });
  else if (current) editor.exec("unsetLink");
}

export const link: KalamiPlugin = {
  name: "link",
  marks: {
    link: {
      attrs: { href: {}, title: { default: null }, target: { default: null } },
      inclusive: false,
      parseDOM: [{
        tag: "a[href]",
        getAttrs: (el) => {
          const href = safeUrl(el.getAttribute("href"));
          return href ? { href, title: el.getAttribute("title"), target: el.getAttribute("target") === "_blank" ? "_blank" : null } : false;
        },
      }],
      toDOM: ({ attrs }) => {
        const out: Record<string, string> = { href: safeUrl(attrs.href) ?? "" };
        if (attrs.title) out.title = attrs.title;
        if (attrs.target === "_blank") Object.assign(out, { target: "_blank", rel: "noopener noreferrer" });
        return ["a", out, 0];
      },
    },
  },
  commands: (ctx) => ({
    setLink: ({ href, text, target = null, title = null }: { href: string; text?: string; target?: string | null; title?: string | null }) => (state, dispatch) => {
      const type = state.schema.marks.link;
      const url = safeUrl(normalizeUrl(href));
      if (!url) return false;
      const { selection, tr } = state;
      const range = selection.empty ? markRange(selection.$from, type) : selection;
      // Attributes that plugins added to an existing link stay on it.
      const mark = type.create({ ...ctx.editor.getAttributes("link"), href: url, target, title });
      if (!canMark(state, type)) return false;
      if (range) tr.removeMark(range.from, range.to, type).addMark(range.from, range.to, mark);
      else {
        const label = text || href;
        tr.insertText(label).addMark(selection.from, selection.from + label.length, mark);
      }
      dispatch?.(tr.scrollIntoView());
      return true;
    },
    unsetLink: () => (state, dispatch) => {
      const type = state.schema.marks.link;
      const range = state.selection.empty ? markRange(state.selection.$from, type) : state.selection;
      if (!range || !state.doc.rangeHasMark(range.from, range.to, type)) return false;
      dispatch?.(state.tr.removeMark(range.from, range.to, type));
      return true;
    },
    editLink: (anchor?: HTMLElement) => (state, dispatch) => {
      if (!canMark(state, state.schema.marks.link)) return false;
      if (dispatch) void editLink(ctx, anchor);
      return true;
    },
  }),
  shortcuts: { "Mod-k": "editLink" },
  toolbar: {
    link: {
      label: "link", icon: "link", group: "insert", shortcut: "Mod-k",
      isActive: ({ editor }) => editor.isActive("link"),
      isEnabled: ({ editor }) => editor.can("editLink"),
      onClick: ({ editor }, anchor) => void editor.exec("editLink", anchor),
    },
  },
};

// ---- Image ----

export type UploadImage = (file: File) => Promise<string>;

const asDataUrl: UploadImage = (file) => new Promise((done, failed) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result as string);
  reader.onerror = () => failed(reader.error);
  reader.readAsDataURL(file);
});

/** Uploads and inserts, following the position through edits made in the meantime. */
async function insertFiles(editor: Editor, files: File[], pos: number, attrs: Record<string, unknown> = {}) {
  const upload = editor.service<UploadImage>("uploadImage") ?? asDataUrl;
  const off = editor.on("transaction", (tr) => (pos = tr.mapping.map(pos)));
  try {
    for (const file of files) {
      const src = safeUrl(await upload(file), "image");
      if (!src) throw new Error("uploadImage returned an address that is not allowed");
      const { state } = editor.view;
      const image = state.schema.nodes.image?.create({ ...attrs, src });
      if (image) editor.view.dispatch(state.tr.insert(Math.min(pos, state.doc.content.size), image));
    }
  } catch (e) {
    editor.ui.notify("uploadFailed");
    editor.fail(e, "image upload");
  } finally {
    off();
  }
}

async function editImage(editor: Editor, anchor?: HTMLElement) {
  const current = editor.getAttributes("image");
  const values = await editor.ui.form({
    title: "image", anchor,
    fields: [
      { name: "src", label: "imageUrl", type: "url", value: current?.src, placeholder: "https://" },
      { name: "file", label: "imageFile", type: "file", accept: "image/*" },
      { name: "alt", label: "imageAlt", value: current?.alt ?? "" },
      { name: "width", label: "imageWidth", type: "number", value: current?.width ?? "" },
    ],
    validate: (v) => (safeUrl(v.src, "image") === null ? "badUrl" : null),
  });
  if (!values) return;
  const attrs = { alt: values.alt, width: Math.round(+values.width) || null };
  if (values.file) {
    if (current) editor.view.dispatch(editor.view.state.tr.deleteSelection());
    await insertFiles(editor, [values.file], editor.view.state.selection.from, attrs);
  } else if (values.src) editor.exec("setImage", { ...attrs, src: values.src });
}

class ImageView implements NodeView {
  dom: HTMLElement;
  private img: HTMLImageElement;

  constructor(private node: Node, view: EditorView, getPos: () => number | undefined) {
    this.img = h("img");
    const handle = h("span", { class: "kal-image-handle", "aria-hidden": "true" });
    this.dom = h("span", { class: "kal-image" }, this.img, handle);
    this.render(node);
    handle.addEventListener("pointerdown", (e) => {
      if (!view.editable) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startWidth = this.img.offsetWidth;
      const rtl = getComputedStyle(this.dom).direction === "rtl" ? -1 : 1;
      let width = startWidth;
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        width = Math.max(24, Math.round(startWidth + (ev.clientX - startX) * rtl));
        this.img.style.width = `${width}px`;
      };
      const stop = () => {
        handle.removeEventListener("pointermove", move);
        this.img.style.width = "";
        const pos = getPos();
        if (pos === undefined || width === startWidth) return;
        const tr = view.state.tr.setNodeAttribute(pos, "width", width);
        view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("lostpointercapture", stop, { once: true });
    });
  }

  private render(node: Node) {
    this.node = node;
    this.img.src = safeUrl(node.attrs.src, "image") ?? "";
    this.img.alt = node.attrs.alt ?? "";
    this.img.title = node.attrs.title ?? "";
    if (node.attrs.width) this.img.width = node.attrs.width;
    else this.img.removeAttribute("width");
  }

  update(node: Node) {
    if (node.type !== this.node.type) return false;
    this.render(node);
    return true;
  }

  stopEvent(e: Event) {
    return (e.target as HTMLElement).className === "kal-image-handle";
  }

  ignoreMutation() {
    return true;
  }
}

/** Files go through the `uploadImage` service; without one they are embedded as data URLs. */
export const image: KalamiPlugin = {
  name: "image",
  nodes: {
    image: {
      attrs: { src: {}, alt: { default: "" }, title: { default: null }, width: { default: null } },
      inline: true,
      group: "inline",
      draggable: true,
      parseDOM: [{
        tag: "img[src]",
        getAttrs: (el) => {
          const src = safeUrl(el.getAttribute("src"), "image");
          if (!src) return false;
          const width = parseInt(el.style.width.endsWith("px") ? el.style.width : el.getAttribute("width") ?? "", 10);
          const percent = el.style.width.endsWith("%") || el.getAttribute("width")?.endsWith("%");
          return { src, alt: el.getAttribute("alt") ?? "", title: el.getAttribute("title"), width: percent ? null : width || null };
        },
      }],
      toDOM: ({ attrs }) => {
        const out: Record<string, string> = { src: safeUrl(attrs.src, "image") ?? "", alt: attrs.alt ?? "" };
        if (attrs.title) out.title = attrs.title;
        if (attrs.width) out.width = String(attrs.width);
        return ["img", out];
      },
    },
  },
  commands: ({ editor }) => ({
    /** Inserts an image, or updates the selected one. */
    setImage: (attrs: { src: string; alt?: string; title?: string; width?: number | null }) => (state, dispatch) => {
      const src = safeUrl(attrs.src, "image");
      if (!src) return false;
      const { selection } = state;
      const type = state.schema.nodes.image;
      if (selection instanceof NodeSelection && selection.node.type === type) {
        if (dispatch) {
          const tr = state.tr.setNodeMarkup(selection.from, null, { ...selection.node.attrs, ...attrs, src });
          dispatch(tr.setSelection(NodeSelection.create(tr.doc, selection.from)));
        }
        return true;
      }
      if (!selection.$from.parent.inlineContent || selection.$from.parent.type.spec.code) return false;
      dispatch?.(state.tr.replaceSelectionWith(type.create({ ...attrs, src })).scrollIntoView());
      return true;
    },
    editImage: (anchor?: HTMLElement) => (state, dispatch) => {
      const { selection } = state;
      const onImage = selection instanceof NodeSelection && selection.node.type.name === "image";
      if (!onImage && (!selection.$from.parent.inlineContent || selection.$from.parent.type.spec.code)) return false;
      if (dispatch) void editImage(editor, anchor);
      return true;
    },
  }),
  proseMirror: ({ editor }) => {
    const images = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    return [new Plugin({
      props: {
        nodeViews: { image: (node, view, getPos) => new ImageView(node, view, getPos) },
        handlePaste: (view, event) => {
          const files = images(event.clipboardData);
          // Office apps attach a picture of copied text; the text is what is wanted.
          if (!files.length || event.clipboardData?.types.includes("text/html")) return false;
          void insertFiles(editor, files, view.state.selection.from);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          const files = moved ? [] : images(event.dataTransfer);
          if (!files.length) return false;
          event.preventDefault();
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void insertFiles(editor, files, at?.pos ?? view.state.selection.from);
          return true;
        },
        handleDoubleClickOn: (_view, _pos, node) => {
          if (node.type.name !== "image" || !editor.editable) return false;
          return editor.exec("editImage");
        },
      },
    })];
  },
  toolbar: {
    image: {
      label: "image", icon: "image", group: "insert",
      isActive: ({ editor }) => editor.isActive("image"),
      isEnabled: ({ editor }) => editor.can("editImage"),
      onClick: ({ editor }, anchor) => void editor.exec("editImage", anchor),
    },
  },
  styles: `
.kal-content .kal-image { position: relative; display: inline-block; max-width: 100%; line-height: 0 }
.kal-content .kal-image-handle { display: none; position: absolute; inset-inline-end: -6px; bottom: -6px; width: 14px; height: 14px;
  border: 2px solid var(--kal-bg); border-radius: 50%; background: var(--kal-accent); cursor: nwse-resize; touch-action: none }
.kal-content[contenteditable=true] .kal-image.ProseMirror-selectednode .kal-image-handle { display: block }`,
};

// ---- Table ----

const insertTable = (rows = 3, cols = 3, header = true): Command => (state, dispatch) => {
  const { table, tableRow, tableCell, tableHeader } = tableTypes(state.schema.nodes);
  const { $from } = state.selection;
  // No tables inside tables: they are hard to edit and to lay out.
  if (isInTable(state) || $from.parent.type.spec.code) return false;
  const row = (type: any) => tableRow.create(null, Array.from({ length: cols }, () => type.createAndFill()!));
  if (dispatch) {
    const node = table.create(null, Array.from({ length: rows }, (_, i) => row(header && i === 0 ? tableHeader : tableCell)));
    const { tr } = state;
    const start = state.selection.from;
    tr.replaceSelectionWith(node);
    let at = -1;
    tr.doc.nodesBetween(Math.max(0, start - 1), tr.doc.content.size, (n, pos) => {
      if (at < 0 && n.type === table) at = pos;
      return at < 0;
    });
    const end = at + node.nodeSize;
    if (end >= tr.doc.content.size) tr.insert(tr.doc.content.size, state.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

const tableTypes = (nodes: Record<string, any>) => ({
  table: nodes.table, tableRow: nodes.table_row, tableCell: nodes.table_cell, tableHeader: nodes.table_header,
});

const operations: Record<string, Command> = {
  addRowBefore, addRowAfter, deleteRow, addColumnBefore, addColumnAfter, deleteColumn, mergeCells, splitCell, toggleHeaderRow, deleteTable,
};

/** Grid on which the size of a new table is picked. */
function sizePicker({ editor, t }: PluginContext, close: () => void): HTMLElement {
  const size = 8;
  const label = h("div", { class: "kal-grid-label" }, t("insertTable"));
  const cells: HTMLButtonElement[] = [];
  const show = (r: number, c: number) => {
    label.textContent = `${r} × ${c}`;
    cells.forEach((el, i) => el.classList.toggle("on", Math.floor(i / size) < r && i % size < c));
  };
  const grid = h("div", { class: "kal-grid" });
  for (let r = 1; r <= size; r++) {
    for (let c = 1; c <= size; c++) {
      const cell = h("button", {
        type: "button", "aria-label": `${r} × ${c}`,
        onMouseenter: () => show(r, c), onFocus: () => show(r, c),
        onClick: () => {
          close();
          editor.exec("insertTable", r, c);
        },
      });
      cells.push(cell);
      grid.append(cell);
    }
  }
  grid.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: size, ArrowUp: -size }[e.key];
    if (!step) return;
    e.preventDefault();
    cells[cells.indexOf(e.target as HTMLButtonElement) + step]?.focus();
  });
  return h("div", {}, grid, label);
}

const cellMenu = Object.keys(operations);

export const table: KalamiPlugin = {
  name: "table",
  nodes: tableNodes({ tableGroup: "block", cellContent: "block+", cellAttributes: {} }) as any,
  commands: { insertTable, ...Object.fromEntries(Object.entries(operations).map(([name, command]) => [name, () => command])) },
  shortcuts: {
    Tab: goToNextCell(1),
    "Shift-Tab": goToNextCell(-1),
    Backspace: deleteWhole,
    Delete: deleteWhole,
  },
  proseMirror: () => [columnResizing({}), tableEditing()],
  html: {
    output(root) {
      for (const cell of root.querySelectorAll<HTMLElement>("td, th")) {
        const p = cell.children.length === 1 ? cell.children[0] : null;
        if (p?.tagName === "P" && !p.attributes.length) p.replaceWith(...p.childNodes);
        // The widths the user dragged, in a form that works outside the editor.
        const widths = cell.dataset.colwidth?.split(",").map(Number);
        if (widths?.every(Boolean)) cell.style.width = `${widths.reduce((a, b) => a + b)}px`;
      }
    },
  },
  toolbar: {
    table: {
      label: "table", icon: "table", group: "insert",
      isActive: ({ view }) => isInTable(view.state),
      isEnabled: ({ editor, view }) => isInTable(view.state) || editor.can("insertTable"),
      panel(ctx, close) {
        if (!isInTable(ctx.view.state)) return sizePicker(ctx, close);
        const list = h("div", { class: "kal-menu", role: "menu" });
        for (const name of cellMenu) {
          list.append(h("button", {
            type: "button", role: "menuitem", disabled: !ctx.editor.can(name),
            onMousedown: (e: Event) => e.preventDefault(),
            onClick: () => {
              close();
              ctx.editor.exec(name);
            },
          }, ctx.t(name)));
        }
        return list;
      },
    },
  },
  styles: `
.kal-grid { display: grid; grid-template-columns: repeat(8, 22px); gap: 3px; padding: 4px }
.kal-grid button { height: 22px; padding: 0; border: 1px solid var(--kal-border); border-radius: 3px; background: none; cursor: pointer }
.kal-grid button.on { background: var(--kal-active); border-color: var(--kal-accent) }
.kal-grid-label { text-align: center; padding: 4px }
.kal-content .tableWrapper { overflow-x: auto; margin: 0 0 .75em }
.kal-content table { border-collapse: collapse; table-layout: fixed; width: 100%; overflow: hidden }
.kal-content :is(td, th) { position: relative; vertical-align: top; padding: 6px 9px; border: 1px solid var(--kal-border); min-width: 40px; text-align: start }
.kal-content th { background: var(--kal-soft); font-weight: 600 }
.kal-content :is(td, th) > :last-child { margin-bottom: 0 }
.kal-content .selectedCell::after { content: ""; position: absolute; inset: 0; background: var(--kal-accent); opacity: .16; pointer-events: none }
.kal-content .column-resize-handle { position: absolute; right: -2px; top: 0; bottom: 0; width: 4px; background: var(--kal-accent); pointer-events: none; z-index: 1 }
.kal-content.resize-cursor { cursor: col-resize }`,
};

/** With every cell selected, deleting removes the table itself. */
function deleteWhole(...[state, dispatch]: Parameters<Command>): boolean {
  const { selection } = state;
  if (!(selection instanceof CellSelection) || !selection.isRowSelection() || !selection.isColSelection()) return false;
  return deleteTable(state, dispatch);
}
