import { createEditor, type Editor, type EditorOptions } from "kalami-editor";

/** There is no HTMLElement on a server, where this module must still load. */
const Base = (typeof HTMLElement === "undefined" ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * <kalami-editor name="body" value="<p>Hi</p>" locale="ka" toolbar="bold italic | *" placeholder="…" theme="auto" readonly>
 * Set `options` (plugins, services…) before it is attached, or use `el.editor.use(plugin)` at any time.
 * Fires "ready" and "change"; both carry { editor }, "change" also { html }.
 */
export class KalamiElement extends Base {
  static formAssociated = true;
  static observedAttributes = ["value", "readonly"];

  /** Anything createEditor() accepts, except `element`. */
  options: Partial<EditorOptions> = {};
  editor: Editor | null = null;
  private html: string | null = null;
  private internals = this.attachInternals?.();

  connectedCallback() {
    if (this.editor) return;
    // A value assigned before the element was defined hides the accessor; apply it again.
    if (Object.hasOwn(this, "value")) {
      const early = (this as any).value;
      delete (this as any).value;
      this.value = early;
    }
    if (!this.style.display) this.style.display = "block";
    const attr = (name: string) => this.getAttribute(name) ?? undefined;
    this.editor = createEditor({
      locale: attr("locale"),
      toolbar: attr("toolbar") === "none" ? false : attr("toolbar"),
      placeholder: attr("placeholder"),
      theme: attr("theme") as EditorOptions["theme"],
      ariaLabel: attr("aria-label"),
      editable: !this.hasAttribute("readonly"),
      ...this.options,
      element: this,
      content: this.html ?? this.options.content ?? attr("value") ?? "",
    });
    // Native events of the editor's own fields would look like events of this element.
    for (const type of ["input", "change"]) this.editor.dom.addEventListener(type, (e) => e.stopPropagation());
    this.sync(this.editor.getHTML());
    this.editor.on("change", ({ html }) => {
      this.sync(html);
      this.fire("change", { html, editor: this.editor });
    });
    this.editor.on("ready", (editor) => this.fire("ready", { editor }));
  }

  disconnectedCallback() {
    // Moving an element disconnects and connects it at once; the content carries over.
    if (this.editor) this.html = this.editor.getHTML();
    this.editor?.destroy();
    this.editor = null;
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null) {
    if (!this.editor || old === value) return;
    if (name === "readonly") this.editor.setEditable(value === null);
    else this.value = value ?? "";
  }

  get value(): string {
    return this.editor?.getHTML() ?? this.html ?? this.getAttribute("value") ?? "";
  }

  set value(html: string) {
    html = html ?? "";
    this.html = html;
    if (!this.editor || html === this.editor.getHTML()) return;
    this.editor.setHTML(html, { silent: true });
    this.sync(this.editor.getHTML());
  }

  private sync(html: string) {
    this.internals?.setFormValue?.(html);
  }

  private fire(type: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: type === "change" }));
  }
}

export function defineKalamiElement(tag = "kalami-editor") {
  if (typeof customElements !== "undefined" && !customElements.get(tag)) customElements.define(tag, KalamiElement);
}
