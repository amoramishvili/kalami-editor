# kalami-editor

A free, open-source (MIT) WYSIWYG rich text editor for React, Vue, Angular and plain JavaScript, in the spirit of TinyMCE and CKEditor. It reads and writes HTML and Markdown. Every feature, built-in ones included, is a plugin on one API. The core depends on no framework. The engine is [ProseMirror](https://prosemirror.net) (MIT).

**[Live demo](https://amoramishvili.github.io/kalami-editor/)**

```sh
npm install https://github.com/amoramishvili/kalami-editor/releases/download/v0.1.0/kalami-editor-0.1.0.tgz
```

Without a build step, download `kalami.global.js` from the [latest release](https://github.com/amoramishvili/kalami-editor/releases/latest).

## Quick start

```html
<script src="kalami.global.js"></script>
<textarea id="body" name="body"></textarea>
<script>
  const editor = Kalami.createEditor({ element: document.getElementById("body") });
</script>
```

A `<textarea>` stays in sync, so forms submit as usual. In any other element the editor is placed inside.

| Where | How |
| --- | --- |
| Any JS | `import { createEditor } from "kalami-editor"` |
| Web component (Svelte, Solid, HTML…) | `import "kalami-editor/element"`, then `<kalami-editor name="body">` |
| React 18+ | `import { KalamiEditor } from "kalami-editor/react"`: `value`, `onChange`, `ref` |
| Vue 3 | `import { KalamiEditor } from "kalami-editor/vue"`: `v-model`, `:options` |
| Angular 17+ | copy `examples/kalami-editor.component.ts`; works with `ngModel` and reactive forms |

Tested with React 19, Vue 3.5 and Angular 22, in Chromium. The modules load on a server (SSR); the editor itself is created in the browser.

## Options

| Name | Meaning |
| --- | --- |
| `element` | Where to put the editor (required) |
| `content`, `markdown` | Initial content, as HTML or as Markdown |
| `plugins` | Instead of the built-in set, `defaultPlugins()` |
| `extraPlugins` | Your plugins, added to the set |
| `toolbar` | `"bold italic \| link *"`: `\|` separates groups, `*` is everything else; `false` hides it |
| `locale`, `messages` | `"en"` (default) and `"ka"` are included; others: `messages: { de: { bold: "Fett" } }` |
| `icons` | Replaces toolbar icons: `{ bold: "<svg…>" }` |
| `services` | Dependencies, e.g. `{ uploadImage: async (file) => url }` |
| `placeholder`, `editable`, `theme`, `ariaLabel`, `styleNonce`, `onChange` | `theme`: `light`, `dark` or `auto` |

## Writing a plugin

```js
import { definePlugin } from "kalami-editor";

export const today = definePlugin({
  name: "today",
  commands: {
    // Without dispatch, a command only answers whether it applies.
    today: () => (state, dispatch) => {
      dispatch?.(state.tr.insertText(new Date().toLocaleDateString()));
      return true;
    },
  },
  shortcuts: { "Mod-Shift-d": "today" },
  toolbar: { today: { label: "Date", icon: "calendar", command: "today" } },
});

createEditor({ element, extraPlugins: [today] }); // from the start
editor.use(today);                                // or in a running editor
editor.remove("today");
```

| Field | What it does |
| --- | --- |
| `nodes`, `marks` | New blocks and text formats |
| `attributes` | Adds an attribute to another plugin's element |
| `extend` | Rewrites the definition of another plugin's element |
| `commands` | Run with `editor.exec("name", ...args)` |
| `intercept` | Wraps an existing command, to change, extend or block it |
| `shortcuts`, `inputRules` | Keys, and conversions while typing |
| `toolbar` | A button, a dropdown (`menu`), your own panel (`panel`) or your own DOM (`render`) |
| `icons` | Adds icons by name or replaces built-in ones |
| `markdown` | How your elements are written in Markdown |
| `html.input / output / paste` | Processes the HTML on its way in, out, or from the clipboard |
| `styles`, `messages` | CSS and translations |
| `setup(ctx)` | Startup code: `ctx.on`, `ctx.provide`, `ctx.mount`; returns a cleanup function |
| `proseMirror` | Raw ProseMirror plugins, when the above is not enough |
| `requires` | Plugins that must be present |

A plugin with the same name replaces the earlier one, built-in ones included. A broken plugin makes `use()` throw and leaves the editor as it was. Full example: [examples/callout-plugin.js](https://github.com/amoramishvili/kalami-editor/blob/main/examples/callout-plugin.js); types: [src/types.ts](https://github.com/amoramishvili/kalami-editor/blob/main/src/types.ts).

Take ProseMirror from `kalami-editor` (`import { pm } from "kalami-editor"` or `Kalami.pm`), so that only one copy loads.

### Icons

`icon` on a button or menu entry can be:

- SVG markup: `"<svg …>"`
- an image address: `"/img/star.png"`
- the name of a registered icon: `"calendar"`
- CSS classes of an icon font your page loads: `"fa-solid fa-star"`

Icons in the text come from the `icon` plugin. Add your own with `contentIcons({ icons: { logo: "<svg…>" } })`. Icon markup is inserted as is, so only use SVG you trust.

### Modals

```js
// Asks for values. Resolves with them, or with null when dismissed.
const v = await editor.ui.modal({
  title: "Button",
  fields: [
    { name: "text", label: "Text" },
    { name: "size", label: "Size", type: "select", options: ["S", "M", "L"] }, // or a promise
  ],
  validate: (v) => (v.text ? null : "Enter the text"),
});

// Your own DOM.
const answer = await editor.ui.modal({
  title: "Preview", size: "large", content: myElement,
  buttons: [{ label: "Cancel", value: null }, { label: "Insert", value: "yes", primary: true }],
});
```

Field types: `text`, `url`, `number`, `date`, `color`, `checkbox`, `file`, `textarea`, `select`. `editor.ui.form()` takes the same fields and opens next to a button instead.

### Dropdowns

```js
editor.use(dropdown({
  name: "users", label: "Users", icon: "fa-solid fa-user", search: true,
  items: async () => (await (await fetch("/api/users")).json()).map((u) => ({ label: u.name, html: `<b>@${escapeHtml(u.name)}</b>` })),
}));
```

`items` is a list or a function, called each time the dropdown opens. `onSelect(item, ctx)` replaces inserting. In a toolbar item of your own, `menu` takes a promise and `search` too.

### Google events

Both are opt-in.

```js
// Calendar: a searchable dropdown; the chosen event becomes a card in the text.
googleCalendar({ load: googleCalendarLoader({ calendarId: "…", apiKey: "…" }) })

// Analytics: choose which GA4 event a link sends when clicked.
googleAnalytics({ events: [{ name: "generate_lead", label: "Contact request" }] })
```

An API key reads **public** calendars only, and everyone who opens your page can see it, so restrict it to your site in the Google Cloud console. For private calendars pass `accessToken: () => token` from your own OAuth sign-in, or load the events through your server with your own `load`.

On the published page, where gtag.js is loaded, call `trackGoogleEvents()` once.

### Markdown

```js
editor.getMarkdown();
editor.setMarkdown("# Title\n\nSome **bold** text");
createEditor({ element, markdown: "# Title" }); // instead of `content`
```

The toolbar has a Markdown view, and pasted text that is clearly Markdown is formatted (paste with Shift to keep it as it is). Tables, task lists, strikethrough and fenced code are supported; task lists show `[x]` as text, because there are no checkboxes.

What Markdown cannot express, such as colors, alignment or merged cells, is written as HTML inside it, so nothing is lost on the way back. A plugin can give its elements a notation of their own:

```js
markdown: {
  callout: { filter: (el) => el.dataset.callout !== undefined, replacement: (content) => `\n\n> [!NOTE]\n> ${content.trim()}\n\n` },
}
```

Such a rule only covers writing. To read the notation back, provide your own `markdown` service (`ctx.provide("markdown", { toHTML, fromHTML })`) or handle it in `html.input`.

## Editor methods

`getHTML()`, `setHTML(html, { silent })`, `getMarkdown()`, `setMarkdown(md)`, `insertMarkdown(md)`, `getJSON()`, `setJSON()`, `getText()`, `isEmpty()`, `insertHTML(html)`, `exec(name, ...args)`, `can(name, ...args)`, `isActive(name, attrs)`, `getAttributes(name)`, `use(plugin)`, `remove(name)`, `has(name)`, `provide(name, value)`, `service(name)`, `on(event, fn)`, `setEditable(bool)`, `focus()`, `destroy()`; windows: `editor.ui.modal()`, `editor.ui.form()`, `editor.ui.menu()`, `editor.ui.popover()`, `editor.ui.notify()`.

Events: `ready`, `change`, `update`, `transaction`, `focus`, `blur`, `plugins`, `error`, `destroy`.

## Good to know

- **Unknown HTML is dropped.** The editor keeps only what some plugin describes. To keep a tag of your own, install its plugin before loading the content.
- **Clean the HTML on your server too.** The editor drops scripts and dangerous links, but anyone can send a request to your server directly.
- Cards, icons and the like keep their class names; the page that shows the content needs its own styles for them.
- Without `uploadImage`, images are embedded as data URLs and the HTML grows.
- Adding a plugin with a new block or format to a running editor resets the undo history.

## Development

```sh
npm install
npm run build   # dist/
npm test        # browser tests; first run: npx playwright install chromium
```

To release, run `npm version patch` (or `minor`, `major`) on `main`, then `git push`. GitHub Actions tests it and publishes the release.

License: MIT. Licenses of the packages inside `kalami.global.js`: `THIRD-PARTY-LICENSES.txt`.
