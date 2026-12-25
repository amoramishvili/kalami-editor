import type { KalamiPlugin, MenuItem, PluginContext } from "../types.js";
import { h } from "../ui/ui.js";

// ---- Dropdowns of your own ----

export interface DropdownItem {
  label: string;
  description?: string;
  icon?: string;
  /** HTML to put at the cursor. */
  html?: string;
  /** Anything `onSelect` needs. */
  value?: unknown;
}

export interface DropdownOptions {
  name: string;
  label: string;
  icon?: string;
  group?: string;
  search?: boolean;
  /** The entries, or a function that returns or loads them each time the dropdown opens. */
  items: DropdownItem[] | ((ctx: PluginContext) => DropdownItem[] | Promise<DropdownItem[]>);
  /** Default: inserts the item's `html`, or its label. */
  onSelect?(item: DropdownItem, ctx: PluginContext): void;
}

/** A toolbar dropdown in one call. */
export function dropdown(options: DropdownOptions): KalamiPlugin {
  const select = options.onSelect ?? ((item, { editor }) => {
    if (item.html !== undefined) editor.insertHTML(item.html);
    else editor.view.dispatch(editor.view.state.tr.insertText(item.label));
    editor.focus();
  });
  const entries = (items: DropdownItem[]) => items.map((item): MenuItem => ({
    label: item.label, description: item.description, icon: item.icon, onClick: (ctx) => select(item, ctx),
  }));
  return {
    name: options.name,
    toolbar: {
      [options.name]: {
        label: options.label, icon: options.icon, group: options.group, search: options.search,
        menu: (ctx) => {
          const items = typeof options.items === "function" ? options.items(ctx) : options.items;
          return items instanceof Promise ? items.then(entries) : entries(items);
        },
      },
    },
  };
}

// ---- Icons in the text ----

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const ICONS: Record<string, string> = {
  star: svg('<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z"/>'),
  heart: svg('<path d="M12 20S4 15 4 9a4.2 4.2 0 0 1 8-2 4.2 4.2 0 0 1 8 2c0 6-8 11-8 11z"/>'),
  check: svg('<path d="m5 13 4.5 4.5L19 7"/>'),
  cross: svg('<path d="m6 6 12 12M18 6 6 18"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  warning: svg('<path d="M12 4 2.5 20h19zM12 10v4M12 17h.01"/>'),
  phone: svg('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  location: svg('<path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  home: svg('<path d="m3 11 9-8 9 8M5 9.5V20h5v-6h4v6h5V9.5"/>'),
  cart: svg('<path d="M3 4h2l2.5 11h10L20 7H6"/><circle cx="9" cy="19.5" r="1.2"/><circle cx="16.5" cy="19.5" r="1.2"/>'),
  download: svg('<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>'),
  file: svg('<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 5 5"/>'),
  arrowRight: svg('<path d="M4 12h16M14 6l6 6-6 6"/>'),
};

/**
 * Icons inside the text. They take the size and color of the text around them.
 * `contentIcons({ icons: { logo: "<svg…>" } })` adds your own; `builtin: false` leaves only those.
 */
export function contentIcons(options: { icons?: Record<string, string>; builtin?: boolean } = {}): KalamiPlugin {
  const set: Record<string, string> = { ...(options.builtin === false ? {} : ICONS), ...options.icons };
  const draw = (name: string) => {
    const el = h("span", { class: "kal-icon", "data-icon": name });
    // Only markup from the plugin's own set, looked up by name: the document cannot bring its own.
    if (Object.hasOwn(set, name)) el.innerHTML = set[name];
    return el;
  };
  return {
    name: "icon",
    nodes: {
      icon: {
        attrs: { name: {} },
        inline: true,
        group: "inline",
        parseDOM: [{ tag: "span[data-icon]", priority: 60, getAttrs: (el) => (Object.hasOwn(set, el.dataset.icon!) ? { name: el.dataset.icon } : false) }],
        toDOM: (node) => draw(node.attrs.name),
      },
    },
    commands: {
      icon: (name: string) => (state, dispatch) => {
        const { parent } = state.selection.$from;
        if (!Object.hasOwn(set, name) || !parent.inlineContent || parent.type.spec.code) return false;
        const marks = state.storedMarks ?? state.selection.$from.marks();
        dispatch?.(state.tr.replaceSelectionWith(state.schema.nodes.icon.create({ name }, null, marks), false).scrollIntoView());
        return true;
      },
    },
    toolbar: {
      icon: {
        label: "icon", icon: "icon", group: "insert",
        isEnabled: ({ editor }) => editor.can("icon", Object.keys(set)[0]),
        panel: ({ editor, t }, close) => {
          const grid = h("div", { class: "kal-icons" });
          const filter = h("input", { type: "search", class: "kal-filter", placeholder: t("search"), "aria-label": t("search") });
          const fill = () => {
            const names = Object.keys(set).filter((n) => n.toLowerCase().includes(filter.value.trim().toLowerCase()));
            grid.replaceChildren(...names.map((name) => {
              const button = h("button", {
                type: "button", class: "kal-btn", title: name, "aria-label": name,
                onClick: () => {
                  close();
                  editor.exec("icon", name);
                },
              }, draw(name));
              return button;
            }));
            if (!names.length) grid.append(h("p", { class: "kal-note" }, t("nothingFound")));
          };
          filter.addEventListener("input", fill);
          fill();
          return h("div", {}, filter, grid);
        },
      },
    },
    styles: `
.kal-icon { display: inline-block; line-height: 1; vertical-align: -.125em }
.kal-icon svg { display: block; width: 1em; height: 1em }
.kal-icons { display: grid; grid-template-columns: repeat(6, 38px); gap: 2px }
.kal .kal-icons .kal-btn { height: 38px; font-size: 20px }
.kal-icons .kal-note { grid-column: 1 / -1 }`,
  };
}
