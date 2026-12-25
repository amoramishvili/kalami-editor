import { Node, type Schema, Slice } from "prosemirror-model";
import { EditorState, Plugin, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { ReplaceStep } from "prosemirror-transform";
import { EditorView } from "prosemirror-view";
import { keymap } from "prosemirror-keymap";
import { baseKeymap } from "prosemirror-commands";
import { inputRules } from "prosemirror-inputrules";
import type { CommandFactory, EditorEvents, EditorOptions, KalamiPlugin, MarkdownConverter, MarkdownRule, PluginContext, Resolvable, ToolbarItem } from "../types.js";
import { Emitter } from "./emitter.js";
import { parseBody, serialize, toDOM } from "./html.js";
import { buildSchema, touchesSchema } from "./schema.js";
import { messages as builtinMessages } from "./messages.js";
import { UI } from "../ui/ui.js";
import { icons } from "../ui/icons.js";
import { installStyles } from "../ui/styles.js";
import { base } from "../plugins/base.js";

interface Instance {
  plugin: KalamiPlugin;
  ctx: PluginContext;
  cleanups: (() => void)[];
  /** ProseMirror plugins, reused while the schema stays the same so that they keep their state. */
  pm?: { schema: Schema; plugins: Plugin[] };
}

export interface ToolbarEntry {
  name: string;
  item: ToolbarItem;
  ctx: PluginContext;
}

export function resolve<T>(value: Resolvable<T> | undefined, ctx: PluginContext): T | undefined {
  return typeof value === "function" ? (value as (ctx: PluginContext) => T)(ctx) : value;
}

export class Editor {
  /** Keeps Vue from wrapping the editor in a reactive proxy, which would break it. */
  readonly __v_skip = true;
  readonly dom: HTMLElement;
  readonly ui: UI;
  view!: EditorView;
  schema!: Schema;

  private emitter = new Emitter<EditorEvents>();
  private instances: Instance[] = [];
  private commands = new Map<string, CommandFactory>();
  private services = new Map<string, unknown[]>();
  private textarea: HTMLTextAreaElement | null = null;
  private lastHTML = "";
  private destroyed = false;

  constructor(readonly options: EditorOptions) {
    const { element } = options;
    if (!element) throw new Error("Kalami: `element` is missing");
    for (const [name, value] of Object.entries(options.services ?? {})) this.provide(name, value);

    this.ui = new UI(this);
    this.dom = this.ui.root;
    let content = options.content;
    if (element.tagName === "TEXTAREA") {
      this.textarea = element as HTMLTextAreaElement;
      content ??= this.textarea.value;
      this.textarea.after(this.dom);
    } else {
      element.append(this.dom);
    }

    try {
      installStyles(this.dom, "core", undefined, options.styleNonce);
      this.install([...(options.plugins ?? defaults()), ...(options.extraPlugins ?? [])], content ?? "");
    } catch (e) {
      this.dom.remove();
      throw e;
    }
    if (this.textarea) this.textarea.style.display = "none";
    if (options.markdown !== undefined) this.setMarkdown(options.markdown, { silent: true });
    this.lastHTML = this.getHTML();
    if (options.onChange) this.on("change", ({ html }) => options.onChange!(html, this));
    // Lets the caller attach listeners first.
    queueMicrotask(() => this.destroyed || this.emit("ready", this));
  }

  // ---- Plugins ----

  /** Adds a plugin to a running editor. One with the same name is replaced. */
  use(plugin: KalamiPlugin): this {
    const list = this.instances.map((i) => i.plugin).filter((p) => p !== base);
    const at = list.findIndex((p) => p.name === plugin.name);
    if (at < 0) list.push(plugin);
    else list[at] = plugin;
    this.install(list);
    return this;
  }

  /** Removes a plugin. Content that only it understands is reduced to what the others can hold. */
  remove(name: string): this {
    if (name === base.name) throw new Error("Kalami: the base plugin cannot be removed");
    const list = this.instances.map((i) => i.plugin).filter((p) => p !== base);
    if (list.some((p) => p.name === name)) this.install(list.filter((p) => p.name !== name));
    return this;
  }

  has(name: string): boolean {
    return this.instances.some((i) => i.plugin.name === name);
  }

  get plugins(): string[] {
    return this.instances.map((i) => i.plugin.name);
  }

  /** Builds everything first and switches over only if that worked, so a broken plugin changes nothing. */
  private install(list: KalamiPlugin[], content?: string) {
    const ordered = order([base, ...list]);
    const old = { schema: this.schema, commands: this.commands, instances: this.instances };
    const relevant = (l: KalamiPlugin[]) => l.filter(touchesSchema);
    const before = relevant(old.instances.map((i) => i.plugin));
    const after = relevant(ordered);
    const schemaChanged = !old.schema || before.length !== after.length || before.some((p, i) => p !== after[i]);

    const instances = ordered.map((p) => old.instances.find((i) => i.plugin === p) ?? this.instantiate(p));
    let state: EditorState;
    try {
      if (schemaChanged) this.schema = buildSchema(ordered);
      this.instances = instances;
      this.commands = this.collectCommands(instances);
      const plugins = this.collectProseMirror(instances);
      if (content !== undefined) state = EditorState.create({ doc: this.parse(content), plugins });
      else if (schemaChanged) state = this.migrate(plugins);
      else state = this.view.state.reconfigure({ plugins });
    } catch (e) {
      Object.assign(this, old);
      throw e;
    }

    for (const i of old.instances) if (!instances.includes(i)) this.dispose(i);
    for (const { plugin } of instances) {
      if (plugin.styles) installStyles(this.dom, plugin.name, plugin.styles, this.options.styleNonce);
    }
    // Starts out bare, so that `editor.view` exists by the time plugins draw anything.
    if (!this.view) this.createView(EditorState.create({ schema: this.schema }));
    this.view.updateState(state);
    this.ui.renderToolbar();

    for (const i of instances) {
      if (old.instances.includes(i)) continue;
      try {
        const cleanup = i.plugin.setup?.(i.ctx);
        if (typeof cleanup === "function") i.cleanups.push(cleanup);
      } catch (e) {
        this.fail(e, i.plugin.name);
      }
    }
    if (content === undefined) {
      this.emit("plugins", this.plugins);
      this.changed();
      this.emit("update", this);
    }
  }

  private instantiate(plugin: KalamiPlugin): Instance {
    const editor = this;
    const cleanups: (() => void)[] = [];
    const ctx: PluginContext = {
      editor,
      get schema() { return editor.schema; },
      get view() { return editor.view; },
      t: (key) => editor.t(key),
      on: (event, fn) => void cleanups.push(editor.on(event, fn)),
      provide: (name, value) => void cleanups.push(editor.provide(name, value)),
      mount: (region, el) => {
        editor.ui.region(region).append(el);
        cleanups.push(() => el.remove());
      },
    };
    return { plugin, ctx, cleanups };
  }

  private dispose(instance: Instance) {
    for (const fn of instance.cleanups.splice(0).reverse()) {
      try {
        fn();
      } catch (e) {
        this.fail(e, instance.plugin.name);
      }
    }
  }

  private collectCommands(instances: Instance[]) {
    const commands = new Map<string, CommandFactory>();
    for (const { plugin, ctx } of instances) {
      for (const [name, fn] of Object.entries(resolve(plugin.commands, ctx) ?? {})) commands.set(name, fn);
    }
    for (const { plugin, ctx } of instances) {
      for (const [name, wrap] of Object.entries(resolve(plugin.intercept, ctx) ?? {})) {
        const next = commands.get(name);
        if (next) commands.set(name, wrap(next));
      }
    }
    return commands;
  }

  private collectProseMirror(instances: Instance[]): Plugin[] {
    const out: Plugin[] = [];
    // Later plugins come first, so your own shortcuts win over the built-in ones.
    for (const i of [...instances].reverse()) {
      if (i.pm?.schema !== this.schema) {
        const plugins: Plugin[] = [];
        const shortcuts = resolve(i.plugin.shortcuts, i.ctx);
        if (shortcuts) {
          const map: Record<string, Command> = {};
          for (const [key, target] of Object.entries(shortcuts)) {
            if (typeof target === "function") map[key] = target;
            else {
              const [name, ...args] = Array.isArray(target) ? target : [target];
              // Looked up on each press, so replaced and wrapped commands apply.
              map[key] = (state, dispatch, view) => this.command(name)(...args)(state, dispatch, view);
            }
          }
          plugins.push(keymap(map));
        }
        const rules = resolve(i.plugin.inputRules, i.ctx);
        if (rules?.length) plugins.push(inputRules({ rules }));
        plugins.push(...(resolve(i.plugin.proseMirror, i.ctx) ?? []));
        i.pm = { schema: this.schema, plugins };
      }
      out.push(...i.pm.plugins);
    }
    out.push(keymap(baseKeymap));
    return out;
  }

  /** Moves the document over to a new schema. */
  private migrate(plugins: Plugin[]): EditorState {
    const old = this.view.state;
    let doc: Node;
    try {
      doc = Node.fromJSON(this.schema, old.doc.toJSON());
      doc.check();
    } catch {
      // Some node or mark no longer exists: go through HTML, which degrades gracefully.
      doc = parseBody(this.schema, serialize(old.doc));
    }
    const at = (pos: number) => doc.resolve(Math.min(pos, doc.content.size));
    return EditorState.create({ doc, plugins, selection: TextSelection.between(at(old.selection.anchor), at(old.selection.head)) });
  }

  // ---- Content ----

  /** The document as HTML; an empty string when there is nothing in it. */
  getHTML(): string {
    if (this.isEmpty()) return "";
    const body = serialize(this.view.state.doc);
    for (const { plugin } of this.instances) plugin.html?.output?.(body);
    return body.innerHTML;
  }

  /** Replaces the document. With `silent`, no change event fires and it cannot be undone. */
  setHTML(html: string, { silent = false } = {}): this {
    return this.setDoc(this.parse(html), silent);
  }

  /** The document as Markdown. What Markdown cannot express stays as HTML inside it. */
  getMarkdown(): string {
    return this.markdown().fromHTML(this.getHTML());
  }

  /** Replaces the document with Markdown, which may contain HTML. */
  setMarkdown(markdown: string, options?: { silent?: boolean }): this {
    return this.setHTML(this.markdown().toHTML(markdown), options);
  }

  insertMarkdown(markdown: string): this {
    return this.insertHTML(this.markdown().toHTML(markdown));
  }

  private markdown(): MarkdownConverter {
    const converter = this.service<MarkdownConverter>("markdown");
    if (!converter) throw new Error('Kalami: the "markdown" plugin is not installed');
    return converter;
  }

  getJSON(): any {
    return this.view.state.doc.toJSON();
  }

  setJSON(json: any, { silent = false } = {}): this {
    const doc = Node.fromJSON(this.schema, json);
    doc.check();
    return this.setDoc(doc, silent);
  }

  getText(): string {
    const { doc } = this.view.state;
    return doc.textBetween(0, doc.content.size, "\n", (leaf) => leaf.type.spec.leafText?.(leaf) ?? "");
  }

  isEmpty(): boolean {
    const { doc } = this.view.state;
    return doc.childCount === 1 && doc.firstChild!.type.name === "paragraph" && doc.firstChild!.content.size === 0;
  }

  /** Inserts HTML at the cursor, in place of the selection. */
  insertHTML(html: string): this {
    const doc = this.parse(html);
    // A lone paragraph is meant as inline content.
    const inline = doc.childCount === 1 && doc.firstChild!.type.name === "paragraph";
    const slice = inline ? new Slice(doc.firstChild!.content, 0, 0) : new Slice(doc.content, 0, 0);
    this.view.dispatch(this.view.state.tr.replaceSelection(slice).scrollIntoView());
    return this;
  }

  private parse(html: string): Node {
    const body = toDOM(html);
    for (const { plugin } of this.instances) plugin.html?.input?.(body);
    return parseBody(this.schema, body);
  }

  private setDoc(doc: Node, silent: boolean): this {
    const { tr } = this.view.state;
    tr.step(new ReplaceStep(0, tr.doc.content.size, new Slice(doc.content, 0, 0)));
    tr.setSelection(TextSelection.atStart(tr.doc));
    if (silent) tr.setMeta("addToHistory", false).setMeta("kalami:silent", true);
    this.view.dispatch(tr);
    return this;
  }

  // ---- Commands ----

  private command(name: string): CommandFactory {
    const fn = this.commands.get(name);
    if (!fn) throw new Error(`Kalami: unknown command "${name}"`);
    return fn;
  }

  /** Runs a command. Returns false when it does not apply here. */
  exec(name: string, ...args: any[]): boolean {
    return this.command(name)(...args)(this.view.state, this.view.dispatch, this.view);
  }

  /** Whether the command would apply, without running it. */
  can(name: string, ...args: any[]): boolean {
    return !!this.commands.get(name)?.(...args)(this.view.state, undefined, this.view);
  }

  get commandNames(): string[] {
    return [...this.commands.keys()];
  }

  /** Whether the selection is inside this node or carries this mark. */
  isActive(name: string, attrs?: Record<string, unknown>): boolean {
    const found = this.getAttributes(name);
    return !!found && Object.entries(attrs ?? {}).every(([k, v]) => found[k] === v);
  }

  /** Attributes of the node or mark at the selection, or null when it is not there. */
  getAttributes(name: string): Record<string, any> | null {
    const { state } = this.view;
    const { empty, $to } = state.selection;
    // With the whole document selected, look at its first block.
    const $from = state.selection.$from.depth ? state.selection.$from : TextSelection.atStart(state.doc).$from;
    const mark = this.schema.marks[name];
    if (mark) {
      if (empty) return mark.isInSet(state.storedMarks ?? $from.marks())?.attrs ?? null;
      let attrs: Record<string, any> | null = null;
      state.doc.nodesBetween($from.pos, $to.pos, (node) => {
        attrs ??= mark.isInSet(node.marks)?.attrs ?? null;
        return !attrs;
      });
      return attrs;
    }
    const selected = (state.selection as { node?: Node }).node;
    if (selected?.type.name === name) return selected.attrs;
    for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === name) return $from.node(d).attrs;
    return null;
  }

  // ---- Services ----

  /** Registers a dependency under a name. The latest one wins; the returned function takes it back. */
  provide(name: string, value: unknown): () => void {
    const stack = this.services.get(name) ?? [];
    this.services.set(name, stack);
    const entry = { value };
    stack.push(entry);
    return () => void (stack.includes(entry) && stack.splice(stack.indexOf(entry), 1));
  }

  service<T = any>(name: string): T | undefined {
    return (this.services.get(name)?.at(-1) as { value: T } | undefined)?.value;
  }

  // ---- Events ----

  on<K extends keyof EditorEvents>(event: K, fn: (payload: EditorEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  private emit<K extends keyof EditorEvents>(event: K, payload: EditorEvents[K]) {
    this.emitter.emit(event, payload, (e) => {
      if (event === "error") console.error("[kalami]", e);
      else this.fail(e, `${event} listener`);
    });
  }

  /** Reports a problem without breaking the editor. */
  fail(error: unknown, source: string) {
    console.error(`[kalami] ${source}:`, error);
    this.emit("error", { error, source });
  }

  // ---- The rest ----

  t(key: string): string {
    const locale = this.locale;
    const find = (l: string) =>
      this.options.messages?.[l]?.[key] ??
      this.instances.findLast((i) => i.plugin.messages?.[l]?.[key])?.plugin.messages![l][key] ??
      builtinMessages[l]?.[key];
    return find(locale) ?? find("en") ?? key;
  }

  /** Looks up an icon by name in the options, the plugins (latest first) and the built-in set. */
  icon(name: string): string | undefined {
    return this.options.icons?.[name] ??
      this.instances.findLast((i) => i.plugin.icons?.[name])?.plugin.icons![name] ??
      (Object.hasOwn(icons, name) ? icons[name] : undefined);
  }

  get locale(): string {
    return this.options.locale ?? "en";
  }

  get editable(): boolean {
    return this.options.editable !== false;
  }

  setEditable(editable: boolean): this {
    this.options.editable = editable;
    this.view.setProps({ editable: () => this.editable });
    this.emit("update", this);
    return this;
  }

  focus(): this {
    this.view.focus();
    return this;
  }

  /** Markdown rules of all plugins; later plugins win. */
  markdownRules(): Record<string, MarkdownRule> {
    return Object.assign({}, ...this.instances.map((i) => i.plugin.markdown));
  }

  /** Toolbar buttons of all plugins, in plugin order. */
  toolbarEntries(): ToolbarEntry[] {
    const map = new Map<string, ToolbarEntry>();
    for (const { plugin, ctx } of this.instances) {
      for (const [name, item] of Object.entries(plugin.toolbar ?? {})) map.set(name, { name, item, ctx });
    }
    return [...map.values()];
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit("destroy", this);
    for (const i of [...this.instances].reverse()) this.dispose(i);
    this.ui.destroy();
    this.view.destroy();
    this.dom.remove();
    if (this.textarea) this.textarea.style.display = "";
    this.emitter.clear();
  }

  private createView(state: EditorState) {
    const { options } = this;
    options.editable = options.editable !== false;
    this.view = new EditorView(this.ui.content, {
      state,
      editable: () => this.editable,
      attributes: () => ({
        class: "kal-content",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": options.ariaLabel ?? this.t("editorLabel"),
        "aria-readonly": String(!this.editable),
      }),
      transformPastedHTML: (html) => {
        const hooks = this.instances.filter((i) => i.plugin.html?.paste);
        if (!hooks.length) return html;
        const body = toDOM(html);
        for (const { plugin } of hooks) plugin.html!.paste!(body);
        return body.innerHTML;
      },
      handleDOMEvents: {
        focus: () => (this.emit("focus", this), false),
        blur: () => (this.emit("blur", this), false),
      },
      dispatchTransaction: (tr: Transaction) => {
        if (this.destroyed) return;
        const { state: next, transactions } = this.view.state.applyTransaction(tr);
        this.view.updateState(next);
        for (const t of transactions) this.emit("transaction", t);
        if (transactions.some((t) => t.docChanged)) this.changed(!!tr.getMeta("kalami:silent"));
        this.emit("update", this);
      },
    });
  }

  private changed(silent = false) {
    const html = this.getHTML();
    if (html === this.lastHTML) return;
    this.lastHTML = html;
    if (this.textarea) this.textarea.value = html;
    if (!silent) this.emit("change", { html, editor: this });
  }
}

/** Sorts so that required plugins come first, keeping the given order otherwise. */
function order(plugins: KalamiPlugin[]): KalamiPlugin[] {
  const byName = new Map<string, KalamiPlugin>();
  for (const p of plugins) {
    if (!p?.name) throw new Error("Kalami: every plugin needs a `name`");
    byName.set(p.name, p);
  }
  const out: KalamiPlugin[] = [];
  const visiting = new Set<string>();
  const visit = (p: KalamiPlugin) => {
    if (out.includes(p)) return;
    if (visiting.has(p.name)) throw new Error(`Kalami: circular \`requires\` at "${p.name}"`);
    visiting.add(p.name);
    for (const dep of p.requires ?? []) {
      const found = byName.get(dep);
      if (!found) throw new Error(`Kalami: plugin "${p.name}" requires "${dep}", which is not installed`);
      visit(found);
    }
    visiting.delete(p.name);
    out.push(p);
  };
  for (const p of byName.values()) visit(p);
  return out;
}

let defaults: () => KalamiPlugin[] = () => [];
/** Set by index.ts, so that the core does not import the plugins it can do without. */
export function setDefaultPlugins(fn: () => KalamiPlugin[]) {
  defaults = fn;
}
