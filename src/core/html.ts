import { DOMParser as PMParser, DOMSerializer, type Node, type Schema } from "prosemirror-model";

/** Parses into an inert document: scripts do not run and images do not load. */
export function toDOM(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, "text/html").body;
}

export function parseBody(schema: Schema, body: HTMLElement): Node {
  return PMParser.fromSchema(schema).parse(body);
}

export function serialize(doc: Node): HTMLElement {
  const target = document.implementation.createHTMLDocument("");
  DOMSerializer.fromSchema(doc.type.schema).serializeFragment(doc.content, { document: target }, target.body);
  keepSpaces(target.body);
  return target.body;
}

/** HTML collapses runs of spaces, so every second one becomes a non-breaking space. */
function keepSpaces(root: HTMLElement) {
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* text */);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    if (/ {2}/.test(text.data) && !text.parentElement?.closest("pre")) text.data = text.data.replace(/ {2}/g, " \u00a0");
  }
}

/** Returns a safe URL, or null when its scheme could run code. */
export function safeUrl(url: unknown, kind: "link" | "image" = "link"): string | null {
  const s = String(url ?? "").trim();
  // Browsers ignore control characters and whitespace inside a scheme, so "java\nscript:" must not slip by.
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s.replace(/[\u0000-\u0020\u007f-\u009f]/g, ""))?.[1].toLowerCase();
  if (!scheme) return s;
  if (["http", "https", "mailto", "tel", "sms", "ftp"].includes(scheme)) return s;
  if (kind === "image" && (scheme === "blob" || /^data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]/i.test(s))) return s;
  return null;
}

/** Lets a value into a style attribute only if it cannot add further declarations or load anything. */
export function safeCss(value: unknown): string | null {
  const s = String(value ?? "").trim();
  return s && !/[;{}<>\\]|url\s*\(|expression\s*\(|\/\*/i.test(s) ? s : null;
}
