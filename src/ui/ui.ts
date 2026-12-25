import { resolve, type Editor, type ToolbarEntry } from "../core/editor.js";
import type { MenuItem, PluginContext, Region } from "../types.js";

/** Order of the built-in toolbar groups. Groups of your own go before "tools". */
export const DEFAULT_GROUPS = ["history", "block", "font", "inline", "color", "align", "list", "insert", "tools"];

export type SelectOption = string | { value: string; label: string };

export interface FormField {
  name: string;
  /** Message key or literal text. */
  label: string;
  type?: "text" | "url" | "number" | "checkbox" | "file" | "color" | "date" | "textarea" | "select";
  /** Choices of a "select"; may be a promise. */
  options?: SelectOption[] | Promise<SelectOption[]>;
  value?: string | number | boolean;
  placeholder?: string;
  accept?: string;
}

export interface FormOptions {
  title: string;
  fields: FormField[];
  /** Element to open below. Default: the text cursor. */
  anchor?: HTMLElement;
  /** Returns an error text to keep the form open. */
  validate?(values: Record<string, any>): string | null | undefined;
}

export interface ModalButton {
  label: string;
  /** What the promise resolves with. */
  value: unknown;
  primary?: boolean;
}

export interface ModalOptions extends Pick<FormOptions, "title" | "validate"> {
  /** Asks for these values; the promise resolves with them. */
  fields?: FormField[];
  /** Your own DOM. `close(value)` closes the modal and resolves the promise. */
  content?: HTMLElement | ((close: (value?: unknown) => void) => HTMLElement);
  /** Buttons below `content`. Default: one that closes. */
  buttons?: ModalButton[];
  size?: "small" | "medium" | "large";
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...children: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children);
  return el;
}

interface Rendered {
  entry: ToolbarEntry;
  dom: HTMLElement;
  update?(): void;
  destroy?(): void;
}

export class UI {
  readonly root: HTMLElement;
  readonly toolbar: HTMLElement;
  /** Holds the editable area. */
  readonly content: HTMLElement;
  private regions: Record<Region, HTMLElement>;
  private items: Rendered[] = [];
  private closePopover: ((refocus?: boolean) => void) | null = null;
  private frame = 0;
  private modals = new Set<() => void>();
  private lockedBy: string | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private editor: Editor) {
    this.toolbar = h("div", { class: "kal-toolbar", role: "toolbar", "aria-label": editor.t("toolbar") });
    this.content = h("div", { class: "kal-body" });
    const region = (name: string) => h("div", { class: `kal-${name}` });
    this.regions = { top: region("top"), beforeContent: region("before"), afterContent: region("after"), bottom: region("bottom") };
    this.root = h("div", { class: "kal", "data-theme": editor.options.theme ?? "light" },
      this.regions.top, this.toolbar, this.regions.beforeContent, this.content, this.regions.afterContent, this.regions.bottom);

    this.toolbar.addEventListener("keydown", (e) => this.moveFocus(e));
    this.root.addEventListener("keydown", (e) => {
      if (e.altKey && e.key === "F10") {
        e.preventDefault();
        this.toolbar.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
      }
    });
    editor.on("update", () => this.schedule());
  }

  region(name: Region): HTMLElement {
    const el = this.regions[name];
    if (!el) throw new Error(`Kalami: unknown region "${name}"`);
    return el;
  }

  // ---- Toolbar ----

  renderToolbar() {
    this.closePopover?.();
    for (const i of this.items) i.destroy?.();
    this.items = [];
    this.toolbar.replaceChildren();
    for (const group of this.layout()) {
      const el = h("div", { class: "kal-group", role: "group" });
      for (const entry of group) {
        try {
          const rendered = this.renderItem(entry);
          this.items.push(rendered);
          el.append(rendered.dom);
        } catch (e) {
          this.editor.fail(e, `toolbar item ${entry.name}`);
        }
      }
      if (el.childElementCount) this.toolbar.append(el);
    }
    this.update();
  }

  private layout(): ToolbarEntry[][] {
    const { toolbar } = this.editor.options;
    if (toolbar === false) return [];
    const entries = this.editor.toolbarEntries();
    const byGroup = (list: ToolbarEntry[]) => {
      const groups = new Map<string, ToolbarEntry[]>();
      for (const e of list) {
        const name = e.item.group ?? "insert";
        groups.set(name, [...(groups.get(name) ?? []), e]);
      }
      const rank = (g: string) => (DEFAULT_GROUPS.includes(g) ? DEFAULT_GROUPS.indexOf(g) : DEFAULT_GROUPS.length - 1.5);
      return [...groups].sort((a, b) => rank(a[0]) - rank(b[0])).map(([, items]) => items);
    };
    if (!toolbar) return byGroup(entries);

    const tokens = toolbar.split(/\s+/).filter(Boolean);
    const rest = entries.filter((e) => !tokens.includes(e.name));
    const groups: ToolbarEntry[][] = [[]];
    for (const token of tokens) {
      if (token === "|") groups.push([]);
      else if (token === "*") groups.push(...byGroup(rest), []);
      else {
        const found = entries.find((e) => e.name === token);
        // Not an error: the button's plugin may be added later.
        if (found) groups.at(-1)!.push(found);
      }
    }
    return groups.filter((g) => g.length);
  }

  private renderItem(entry: ToolbarEntry): Rendered {
    const { item, ctx, name } = entry;
    if (item.render) return { entry, ...item.render(ctx) };

    const drops = !!(item.menu || item.panel);
    const label = this.editor.t(item.label);
    const button = h("button", {
      type: "button",
      class: `kal-btn${drops ? " kal-btn-menu" : ""}`,
      "data-name": name,
      "aria-label": label,
      title: item.shortcut ? `${label} (${prettyKey(item.shortcut)})` : label,
      ...(drops && { "aria-haspopup": item.menu ? "menu" : "dialog", "aria-expanded": "false" }),
    });
    if (item.icon) button.append(this.renderIcon(item.icon));
    const text = item.text || !item.icon ? h("span", { class: "kal-btn-text" }, label) : null;
    if (text) button.append(text);

    // Keeps the selection in the text while the mouse is on the toolbar.
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", (e) => {
      if (button.getAttribute("aria-expanded") === "true") return this.closePopover?.(true);
      if (item.panel) this.popover(button, (close) => item.panel!(ctx, close));
      else if (item.menu) this.menu(button, resolve(item.menu, ctx)!, ctx, { focus: e.detail === 0, search: item.search });
      else this.run(item, ctx, button);
    });
    return {
      entry,
      dom: button,
      update: () => {
        button.disabled = !this.enabled(entry.item, ctx, name);
        if (item.isActive) button.setAttribute("aria-pressed", String(!!item.isActive(ctx)));
        if (text && item.text) text.textContent = item.text(ctx);
      },
    };
  }

  private enabled(item: MenuItem, ctx: PluginContext, name?: string): boolean {
    if (this.lockedBy) return name === this.lockedBy;
    if (!this.editor.editable) return false;
    if (item.isEnabled) return item.isEnabled(ctx);
    if (!item.command) return true;
    const [command, ...args] = Array.isArray(item.command) ? item.command : [item.command];
    return this.editor.can(command, ...args);
  }

  private run(item: MenuItem, ctx: PluginContext, anchor: HTMLElement) {
    try {
      if (item.onClick) return item.onClick(ctx, anchor);
      if (!item.command) return;
      const [command, ...args] = Array.isArray(item.command) ? item.command : [item.command];
      this.editor.exec(command, ...args);
      if (!this.lockedBy && !this.closePopover) this.editor.focus();
    } catch (e) {
      this.editor.fail(e, `toolbar item ${item.label}`);
    }
  }

  /** Turns an icon as written in a toolbar item into an element. */
  renderIcon(icon: string): HTMLElement {
    const known = this.editor.icon(icon);
    const source = known ?? icon;
    const el = h("span", { class: "kal-icon-box", "aria-hidden": "true" });
    if (source.trimStart().startsWith("<")) el.innerHTML = source;
    else if (/^(https?:|data:image\/|blob:|\.{0,2}\/)/.test(source)) el.append(h("img", { src: source, alt: "" }));
    else el.append(h("i", { class: source }));
    return el;
  }

  /** Disables every button but one, for modes that take over the content. Pass null to unlock. */
  lock(name: string | null) {
    this.lockedBy = name;
    this.update();
  }

  private schedule() {
    this.frame ||= requestAnimationFrame(() => this.update());
  }

  private update() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.root.classList.toggle("kal-readonly", !this.editor.editable);
    for (const { entry, update } of this.items) {
      try {
        update?.();
      } catch (e) {
        this.editor.fail(e, `toolbar item ${entry.name}`);
      }
    }
    // The toolbar is one tab stop; arrow keys move inside it.
    const buttons = [...this.toolbar.querySelectorAll<HTMLButtonElement>("button")];
    const current = buttons.find((b) => b.tabIndex === 0 && !b.disabled) ?? buttons.find((b) => !b.disabled);
    for (const b of buttons) b.tabIndex = b === current ? 0 : -1;
  }

  private moveFocus(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[e.key];
    if (!step) return;
    const buttons = [...this.toolbar.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = buttons.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const next = Number.isFinite(step) ? (at + step + buttons.length) % buttons.length : step < 0 ? 0 : buttons.length - 1;
    buttons[at].tabIndex = -1;
    buttons[next].tabIndex = 0;
    buttons[next].focus();
  }

  // ---- Popovers ----

  /** Opens a floating box below an element (or the text cursor). Returns a function that closes it. */
  popover(anchor: HTMLElement | null, build: (close: () => void) => HTMLElement, onClose?: () => void): () => void {
    this.closePopover?.();
    const box = h("div", { class: "kal-pop" });
    const close = (refocus?: boolean) => {
      if (this.closePopover !== close) return;
      this.closePopover = null;
      box.remove();
      document.removeEventListener("pointerdown", outside, true);
      if (anchor?.hasAttribute("aria-expanded")) anchor.setAttribute("aria-expanded", "false");
      onClose?.();
      if (refocus) this.editor.focus();
    };
    const outside = (e: Event) => {
      const path = e.composedPath();
      if (!path.includes(box) && !(anchor && path.includes(anchor))) close();
    };
    box.append(build(() => close(true)));
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close(true);
    });
    if (anchor?.hasAttribute("aria-expanded")) anchor.setAttribute("aria-expanded", "true");
    this.closePopover = close;
    this.root.append(box);
    this.place(box, anchor);
    document.addEventListener("pointerdown", outside, true);
    return () => close();
  }

  private place(box: HTMLElement, anchor: HTMLElement | null) {
    const root = this.root.getBoundingClientRect();
    const { view } = this.editor;
    const at = anchor ? anchor.getBoundingClientRect() : view.coordsAtPos(view.state.selection.from);
    const left = Math.max(4, Math.min(at.left - root.left, root.width - box.offsetWidth - 6));
    box.style.left = `${left}px`;
    box.style.top = `${at.bottom - root.top + 4}px`;
  }

  /** Opens a list of choices. With a promise, shows progress until it settles. */
  menu(
    anchor: HTMLElement, items: MenuItem[] | Promise<MenuItem[]>, ctx: PluginContext,
    { focus = false, search = false }: { focus?: boolean; search?: boolean } = {},
  ) {
    const list = h("div", { class: "kal-menu", role: "menu" });
    const filter = search ? h("input", { type: "search", class: "kal-filter", placeholder: this.editor.t("search"), "aria-label": this.editor.t("search") }) : null;
    const note = (key: string) => list.replaceChildren(h("p", { class: "kal-note", role: "status" }, this.editor.t(key)));
    const buttons = () => [...list.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];

    const box = h("div", {}, ...(filter ? [filter] : []), list);
    const close = this.popover(anchor, () => box);
    const fill = (all: MenuItem[]) => {
      const query = filter?.value.trim().toLocaleLowerCase() ?? "";
      const shown = all.filter((i) => `${this.editor.t(i.label)} ${i.description ?? ""}`.toLocaleLowerCase().includes(query));
      if (shown.length) list.replaceChildren(...shown.map((i) => this.menuButton(i, ctx, anchor, close)));
      else note("nothingFound");
    };
    box.addEventListener("keydown", (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      const all = buttons();
      if (e.key === "Enter" && e.target === filter) {
        e.preventDefault();
        all[0]?.click();
      }
      if (!step || !all.length) return;
      e.preventDefault();
      const at = all.indexOf(e.target as HTMLButtonElement);
      if (step < 0 && at === 0 && filter) filter.focus();
      else all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length].focus();
    });

    const ready = (all: MenuItem[]) => {
      fill(all);
      filter?.addEventListener("input", () => fill(all));
      if (focus && !filter) buttons()[0]?.focus();
      this.place(box.parentElement!, anchor);
    };
    if (items instanceof Promise) {
      note("loading");
      items.then((all) => box.isConnected && ready(all), (e) => {
        this.editor.fail(e, "dropdown");
        if (box.isConnected) note("loadFailed");
      });
    } else ready(items);
    filter?.focus();
  }

  private menuButton(item: MenuItem, ctx: PluginContext, anchor: HTMLElement, close: () => void) {
    const label = h("span", {}, this.editor.t(item.label));
    if (item.style) label.style.cssText = item.style;
    const button = h("button", {
      type: "button", role: item.isActive ? "menuitemradio" : "menuitem", tabindex: "-1",
      "aria-checked": item.isActive ? String(!!item.isActive(ctx)) : null, disabled: !this.enabled(item, ctx),
      onMousedown: (e: Event) => e.preventDefault(),
      onClick: () => {
        close();
        this.run(item, ctx, anchor);
      },
    });
    if (item.icon) button.append(this.renderIcon(item.icon));
    button.append(item.description ? h("span", {}, label, h("small", {}, item.description)) : label);
    return button;
  }

  /** Shows a small form next to its button. Resolves with the values, or null when dismissed. */
  form(options: FormOptions): Promise<Record<string, any> | null> {
    return new Promise((done) => {
      let first: Field | undefined;
      this.popover(options.anchor ?? null, (close) => {
        const built = this.buildForm(options, close, (values) => {
          done(values);
          close();
        });
        built.form.setAttribute("role", "dialog");
        built.form.setAttribute("aria-label", this.editor.t(options.title));
        first = built.first;
        return built.form;
      }, () => done(null));
      first?.focus();
    });
  }

  /**
   * Opens a dialog over the page.
   * With `fields`, resolves with the values; with `content`, with the value given to `close` or by a button.
   * Resolves with null when dismissed.
   */
  modal<T = any>(options: ModalOptions): Promise<T | null> {
    this.closePopover?.();
    const t = (key: string) => this.editor.t(key);
    return new Promise((done) => {
      const dialog = h("dialog", { class: `kal-modal kal-modal-${options.size ?? "medium"}`, "aria-label": t(options.title) });
      let result: unknown = null;
      const close = (value: unknown = null) => {
        result = value;
        dialog.close();
      };
      const dismiss = () => {
        if (!this.modals.delete(dismiss)) return;
        dialog.remove();
        done(result as T | null);
        this.editor.focus();
      };
      this.modals.add(dismiss);
      // Plain elements with classes: pages often style bare <header> and <h2>.
      dialog.append(h("div", { class: "kal-modal-head" }, h("div", { class: "kal-modal-title" }, t(options.title)),
        h("button", { type: "button", class: "kal-btn", "aria-label": t("close"), onClick: () => close() }, "×")));

      let first: Field | undefined;
      if (options.content) dialog.append(typeof options.content === "function" ? options.content(close) : options.content);
      if (options.fields) {
        const built = this.buildForm({ ...options, fields: options.fields }, () => close(), close);
        first = built.first;
        dialog.append(built.form);
      } else {
        const buttons = options.buttons ?? [{ label: "close", value: null }];
        dialog.append(h("div", { class: "kal-actions" }, ...buttons.map((b) =>
          h("button", { type: "button", class: b.primary && "kal-primary", onClick: () => close(b.value) }, t(b.label)))));
      }

      dialog.addEventListener("close", dismiss);
      // Keys pressed here are not meant for the editor behind, such as Escape in full-screen mode.
      dialog.addEventListener("keydown", (e) => e.stopPropagation());
      // The backdrop belongs to the dialog element itself.
      dialog.addEventListener("pointerdown", (e) => {
        if (e.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
      });
      this.root.append(dialog);
      dialog.showModal();
      first?.focus();
    });
  }

  private buildForm(options: FormOptions, cancel: () => void, submit: (values: Record<string, any>) => void) {
    const t = (key: string) => this.editor.t(key);
    const inputs: Record<string, Field> = {};
    const error = h("p", { role: "alert", hidden: true });
    const form = h("form", { class: "kal-form", novalidate: true });
    for (const f of options.fields) {
      const input = this.buildField(f);
      inputs[f.name] = input;
      form.append(f.type === "checkbox"
        ? h("label", { class: "kal-check" }, input, t(f.label))
        : h("label", {}, t(f.label), input));
    }
    form.append(error, h("div", { class: "kal-actions" },
      h("button", { type: "button", onClick: () => cancel() }, t("cancel")),
      h("button", { type: "submit", class: "kal-primary" }, t("ok"))));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      // The editor may itself sit inside a form.
      e.stopPropagation();
      const values = Object.fromEntries(options.fields.map((f) => {
        const el = inputs[f.name];
        if (f.type === "checkbox") return [f.name, (el as HTMLInputElement).checked];
        if (f.type === "file") return [f.name, (el as HTMLInputElement).files?.[0] ?? null];
        return [f.name, el.value.trim()];
      }));
      const problem = options.validate?.(values);
      error.hidden = !problem;
      if (problem) error.textContent = t(problem);
      else submit(values);
    });
    return { form, first: inputs[options.fields[0]?.name] as Field | undefined };
  }

  private buildField(f: FormField): Field {
    const t = (key: string) => this.editor.t(key);
    if (f.type === "textarea") {
      const area = h("textarea", { name: f.name, placeholder: f.placeholder, rows: 4 });
      area.value = String(f.value ?? "");
      return area;
    }
    if (f.type === "select") {
      const select = h("select", { name: f.name });
      const fill = (options: SelectOption[]) => {
        select.replaceChildren(...options.map((o) => {
          const { value, label } = typeof o === "string" ? { value: o, label: o } : o;
          return h("option", { value }, t(label));
        }));
        if (f.value != null) select.value = String(f.value);
        select.disabled = false;
      };
      if (f.options instanceof Promise) {
        select.disabled = true;
        select.append(h("option", { value: "" }, t("loading")));
        f.options.then(fill, (e) => {
          select.replaceChildren(h("option", { value: "" }, t("loadFailed")));
          this.editor.fail(e, `field ${f.name}`);
        });
      } else fill(f.options ?? []);
      return select;
    }
    const input = h("input", {
      type: f.type === "url" ? "text" : f.type ?? "text", name: f.name, placeholder: f.placeholder, accept: f.accept,
      ...(f.type === "url" && { inputmode: "url", autocapitalize: "off", spellcheck: "false" }),
    });
    if (f.type === "checkbox") input.checked = !!f.value;
    else if (f.type !== "file" && f.value != null) input.value = String(f.value);
    return input;
  }

  /** Shows a short message over the editor. */
  notify(text: string) {
    this.root.querySelector(":scope > .kal-notice")?.remove();
    clearTimeout(this.noticeTimer);
    const el = h("div", { class: "kal-notice", role: "status" }, this.editor.t(text));
    this.root.append(el);
    this.noticeTimer = setTimeout(() => el.remove(), 4000);
  }

  destroy() {
    this.closePopover?.();
    for (const dismiss of [...this.modals]) dismiss();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.noticeTimer);
    for (const i of this.items) i.destroy?.();
  }
}

function prettyKey(key: string): string {
  const mac = /Mac|iP(hone|[oa]d)/.test(navigator.platform);
  return key.split("-").map((k) => (k === "Mod" ? (mac ? "⌘" : "Ctrl") : k.length === 1 ? k.toUpperCase() : k)).join(mac ? "" : "+");
}
