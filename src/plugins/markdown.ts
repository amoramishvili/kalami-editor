import { Marked } from "marked";
import { Plugin } from "prosemirror-state";
import TurndownService from "turndown";
import type { Editor } from "../core/editor.js";
import { toDOM } from "../core/html.js";
import type { KalamiPlugin, MarkdownConverter } from "../types.js";
import { sourceView } from "./tools.js";

const parser = new Marked({ gfm: true });

/** Elements with attributes that Markdown has no notation for; writing them as Markdown would lose something. */
const isStyled = (el: Element) => el.hasAttribute("style") || el.hasAttribute("class");
const outer = (el: HTMLElement) => el.outerHTML;

function converter(editor: Editor): MarkdownConverter {
  return {
    toHTML(markdown) {
      const body = toDOM(parser.parse(markdown, { async: false }));
      // There are no checkboxes in the editor, so task lists keep theirs as text.
      for (const box of body.querySelectorAll<HTMLInputElement>("li input[type=checkbox]")) {
        box.replaceWith(box.hasAttribute("checked") ? "[x] " : "[ ] ");
      }
      // The parser ends code with a line break that is not part of it.
      for (const code of body.querySelectorAll("pre > code")) code.textContent = code.textContent!.replace(/\n$/, "");
      return body.innerHTML;
    },

    fromHTML(html) {
      const service = new TurndownService({
        headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", hr: "---", emDelimiter: "*", br: "\\",
        // Atoms such as icons have no text, which Turndown would take for empty and leave out.
        blankReplacement: (_content, node) => {
          const el = node as HTMLElement;
          if (el.querySelector("[data-icon]") || el.matches("[data-icon]")) return outer(el);
          return (el as any).isBlock ? "\n\n" : "";
        },
      });
      service.addRule("strike", { filter: ["s", "del"], replacement: (content) => `~~${content}~~` });
      service.addRule("listItem", {
        filter: "li",
        replacement(content, node, options) {
          const list = node.parentElement!;
          const index = [...list.children].indexOf(node as Element);
          const marker = list.nodeName === "OL" ? `${(+list.getAttribute("start")! || 1) + index}. ` : `${options.bulletListMarker} `;
          const text = content.trim().replace(/^\\\[([ x])\\\]/, "[$1]").replace(/\n(?=.)/g, `\n${" ".repeat(marker.length)}`);
          return `${marker}${text}${node.nextSibling ? "\n" : ""}`;
        },
      });
      service.addRule("table", {
        filter: "table",
        replacement(_content, node) {
          const rows = [...(node as HTMLTableElement).rows].map((r) => [...r.cells]);
          const simple = rows[0]?.every((c) => c.tagName === "TH") && rows.slice(1).flat().every((c) => c.tagName === "TD") &&
            rows.flat().every((c) => c.colSpan === 1 && c.rowSpan === 1 && !isStyled(c) && !c.querySelector("p, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6, hr, div"));
          if (!simple) return `\n\n${outer(node as HTMLElement)}\n\n`;
          const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
          const text = (c: HTMLElement) => service.turndown(c.innerHTML).replace(/\\?\n/g, "<br>").replace(/\|/g, "\\|");
          const [head, ...body] = rows.map((r) => r.map(text));
          return `\n\n${[line(head), line(head.map(() => "---")), ...body.map(line)].join("\n")}\n\n`;
        },
      });
      // Added last, so these are asked first.
      service.addRule("inlineHTML", {
        filter: (node) => ["U", "SUB", "SUP"].includes(node.nodeName) || (node.nodeName === "SPAN" && node.attributes.length > 0),
        replacement: (content, node) => {
          const shell = (node.cloneNode(false) as HTMLElement).outerHTML;
          const at = shell.lastIndexOf("</");
          return (node as HTMLElement).hasAttribute("data-icon") ? outer(node as HTMLElement) : shell.slice(0, at) + content + shell.slice(at);
        },
      });
      service.addRule("asHTML", {
        filter: (node) => (/^(P|H[1-6]|DIV)$/.test(node.nodeName) && isStyled(node)) ||
          (node.nodeName === "IMG" && node.hasAttribute("width")) ||
          (node.nodeName === "A" && (node.hasAttribute("target") || Object.keys(node.dataset).length > 0)),
        replacement: (_content, node) => (/^(A|IMG)$/.test(node.nodeName) ? outer(node as HTMLElement) : `\n\n${outer(node as HTMLElement)}\n\n`),
      });
      for (const [name, rule] of Object.entries(editor.markdownRules())) {
        service.addRule(`plugin:${name}`, rule as unknown as TurndownService.Rule);
      }
      return service.turndown(toDOM(html));
    },
  };
}

/** Whether pasted text is clearly Markdown. One sign is not enough unless it is unmistakable. */
export function looksLikeMarkdown(text: string): boolean {
  if (/^ {0,3}(```|~~~)/m.test(text) || /^\|?.+\|.+\n\|? *:?-{3,}:? *\|/m.test(text)) return true;
  const signs = [
    /^#{1,6} \S/m, /^ {0,3}[-*+] \S.*\n(?:.*\n)*? {0,3}[-*+] \S/m, /^ {0,3}\d+\. \S.*\n(?:.*\n)*? {0,3}\d+\. \S/m,
    /\*\*[^\s*][^*\n]*\*\*/, /\[[^\]\n]+\]\([^)\s]+\)/, /^> \S/m, /(^|\s)`[^`\n]+`/,
  ];
  const found = signs.filter((s) => s.test(text)).length;
  return found >= 2 || (found === 1 && (signs[0].test(text) || signs[3].test(text) || signs[4].test(text)));
}

const view = sourceView({
  name: "markdown", icon: "markdown",
  read: (editor) => editor.getMarkdown(),
  write: (editor, text) => void editor.setMarkdown(text),
});

/**
 * getMarkdown(), setMarkdown(), a Markdown view, and conversion of pasted Markdown.
 * Paste with Shift to keep the text as it is.
 */
export const markdown: KalamiPlugin = {
  name: "markdown",
  ...view,
  setup(ctx) {
    ctx.provide("markdown", converter(ctx.editor));
    return view.setup!(ctx);
  },
  proseMirror: ({ editor }) => {
    let shift = false;
    return [new Plugin({
      props: {
        handleKeyDown: (_view, e) => {
          shift = e.shiftKey && e.keyCode === 86;
          return false;
        },
        handlePaste: (v, event) => {
          const data = event.clipboardData;
          const text = data?.getData("text/plain") ?? "";
          if (shift || !data || data.types.includes("text/html") || v.state.selection.$from.parent.type.spec.code || !looksLikeMarkdown(text)) return false;
          editor.insertMarkdown(text);
          return true;
        },
      },
    })];
  },
};
