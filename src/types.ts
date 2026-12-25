import type { MarkSpec, NodeSpec, Schema } from "prosemirror-model";
import type { Command, EditorState, Plugin as ProseMirrorPlugin, Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { InputRule } from "prosemirror-inputrules";
import type { Editor } from "./core/editor.js";

export type { Command, EditorState, EditorView, InputRule, MarkSpec, NodeSpec, ProseMirrorPlugin, Schema, Transaction };

/** Called with the arguments of `editor.exec(name, ...args)`; returns a ProseMirror command. */
export type CommandFactory = (...args: any[]) => Command;

/** What every plugin callback receives. Listeners and services added through it are removed with the plugin. */
export interface PluginContext {
  readonly editor: Editor;
  readonly schema: Schema;
  readonly view: EditorView;
  t(key: string): string;
  on<K extends keyof EditorEvents>(event: K, fn: (payload: EditorEvents[K]) => void): void;
  provide(name: string, value: unknown): void;
  /** Put your own element into a region of the editor frame. */
  mount(region: Region, el: HTMLElement): void;
}

export type Region = "top" | "beforeContent" | "afterContent" | "bottom";

/** A value, or a function that gets the plugin context and returns the value. */
export type Resolvable<T> = T | ((ctx: PluginContext) => T);

export interface MenuItem {
  /** Message key or literal text. */
  label: string;
  /** A second, quieter line. */
  description?: string;
  /** Name from the icon registry, SVG markup, image address, or CSS classes of an icon font ("fa-solid fa-star"). */
  icon?: string;
  /** CSS applied to the label, to preview fonts and headings. */
  style?: string;
  command?: string | [name: string, ...args: any[]];
  onClick?(ctx: PluginContext, anchor: HTMLElement): void;
  isActive?(ctx: PluginContext): boolean;
  isEnabled?(ctx: PluginContext): boolean;
}

export interface ToolbarItem extends MenuItem {
  /** Buttons of one group sit together. Any name works; see DEFAULT_GROUPS for the built-in ones. */
  group?: string;
  /** Shown in the tooltip, e.g. "Mod-b". Declare the actual binding in `shortcuts`. */
  shortcut?: string;
  /** Dropdown entries. May be a promise, to load them from a server each time the dropdown opens. */
  menu?: Resolvable<MenuItem[] | Promise<MenuItem[]>>;
  /** Adds a filter field to the dropdown. */
  search?: boolean;
  /** Dropdown with your own DOM. */
  panel?(ctx: PluginContext, close: () => void): HTMLElement;
  /** Text on the button instead of an icon, recomputed on each update. */
  text?(ctx: PluginContext): string;
  /** Takes over rendering completely. */
  render?(ctx: PluginContext): { dom: HTMLElement; update?(): void; destroy?(): void };
}

export interface AttributeSpec {
  default?: unknown;
  parse(el: HTMLElement): unknown;
  /** Returns DOM attributes, or null to add none. */
  render(value: any): Record<string, string> | null;
}

export interface KalamiPlugin {
  name: string;
  /** Names of plugins that must be present. They are installed first. */
  requires?: string[];

  // What a document can contain
  nodes?: Record<string, NodeSpec>;
  marks?: Record<string, MarkSpec>;
  /** Adds attributes to nodes or marks that other plugins define. */
  attributes?: { types: string[]; attrs: Record<string, AttributeSpec> }[];
  /** Rewrites a node or mark definition of another plugin. */
  extend?: Record<string, (spec: any) => any>;

  // Behaviour
  commands?: Resolvable<Record<string, CommandFactory>>;
  /** Wraps commands of other plugins: call `next` to go on, or skip it to block. */
  intercept?: Resolvable<Record<string, (next: CommandFactory) => CommandFactory>>;
  shortcuts?: Resolvable<Record<string, string | [name: string, ...args: any[]] | Command>>;
  inputRules?: Resolvable<InputRule[]>;
  /** Raw ProseMirror plugins, for anything the rest of this interface does not cover. */
  proseMirror?: Resolvable<ProseMirrorPlugin[]>;

  /** How this plugin's elements look in Markdown, as Turndown rules. Without a rule they stay as HTML. */
  markdown?: Record<string, MarkdownRule>;

  /** Edit the HTML as a DOM tree on its way in, out, or from the clipboard. */
  html?: {
    input?(root: HTMLElement): void;
    output?(root: HTMLElement): void;
    paste?(root: HTMLElement): void;
  };

  // Interface
  toolbar?: Record<string, ToolbarItem>;
  /** Adds icons to the registry, or replaces built-in ones: { bold: "<svg…>" } */
  icons?: Record<string, string>;
  /** CSS text. */
  styles?: string;
  /** Translations: { en: { key: "text" }, ka: { key: "…" } } */
  messages?: Messages;

  /** Runs once the editor is ready. May return a cleanup function. */
  setup?(ctx: PluginContext): void | (() => void);
}

export interface MarkdownRule {
  /** Tag names, or a test. */
  filter: string | string[] | ((el: HTMLElement) => boolean);
  replacement(content: string, el: HTMLElement): string;
}

/** What the "markdown" service offers. Provide your own to use another parser. */
export interface MarkdownConverter {
  toHTML(markdown: string): string;
  fromHTML(html: string): string;
}

export type Messages = Record<string, Record<string, string>>;

export interface EditorEvents {
  ready: Editor;
  /** The document changed. */
  change: { html: string; editor: Editor };
  /** Anything changed: document, selection, plugins, mode. */
  update: Editor;
  transaction: Transaction;
  focus: Editor;
  blur: Editor;
  plugins: string[];
  error: { error: unknown; source: string };
  destroy: Editor;
}

export interface EditorOptions {
  /** Where to put the editor. A <textarea> is hidden and kept in sync, so forms keep working. */
  element: HTMLElement;
  content?: string;
  /** Initial content as Markdown, instead of `content`. */
  markdown?: string;
  /** Default: all built-in plugins. */
  plugins?: KalamiPlugin[];
  /** Added after `plugins`; the usual place for your own. */
  extraPlugins?: KalamiPlugin[];
  /**
   * `"bold italic | link *"`: names in order, `|` separates groups, `*` stands for everything not named.
   * Default: all buttons by group. `false`: no toolbar.
   */
  toolbar?: string | false;
  locale?: string;
  messages?: Messages;
  /** Replaces icons by name, over those of all plugins. */
  icons?: Record<string, string>;
  placeholder?: string;
  editable?: boolean;
  theme?: "light" | "dark" | "auto";
  /** Dependencies that plugins look up with `editor.service(name)`. */
  services?: Record<string, unknown>;
  ariaLabel?: string;
  /** For pages with a strict Content-Security-Policy. */
  styleNonce?: string;
  onChange?(html: string, editor: Editor): void;
}
