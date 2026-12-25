// A complete custom plugin: its own block, command, dropdown, shortcut, typing shorthand, translations and styles.
//   createEditor({ element, extraPlugins: [callout] })   or later   editor.use(callout)
import { definePlugin, pm } from "kalami-editor";

const TONES = ["info", "warning", "success"];

export const callout = definePlugin({
  name: "callout",

  // <div data-callout="info">…</div>
  nodes: {
    callout: {
      attrs: { tone: { default: "info" } },
      content: "block+",
      group: "block",
      defining: true,
      parseDOM: [{
        tag: "div[data-callout]",
        getAttrs: (el) => ({ tone: TONES.includes(el.dataset.callout) ? el.dataset.callout : "info" }),
      }],
      toDOM: (node) => ["div", { "data-callout": node.attrs.tone, class: `callout callout-${node.attrs.tone}` }, 0],
    },
  },

  // A command gets (state, dispatch). Without dispatch it only answers whether it applies.
  commands: {
    callout: (tone = "info") => (state, dispatch) => {
      const type = state.schema.nodes.callout;
      const { $from } = state.selection;
      for (let d = $from.depth; d > 0; d--) {
        const node = $from.node(d);
        if (node.type !== type) continue;
        if (node.attrs.tone === tone) return pm.commands.lift(state, dispatch);
        dispatch?.(state.tr.setNodeAttribute($from.before(d), "tone", tone));
        return true;
      }
      return pm.commands.wrapIn(type, { tone })(state, dispatch);
    },
  },

  shortcuts: { "Mod-Alt-c": "callout" },

  // "!! " at the start of a line.
  inputRules: ({ schema }) => [pm.inputrules.wrappingInputRule(/^!!\s$/, schema.nodes.callout)],

  toolbar: {
    callout: {
      label: "callout",
      group: "insert",
      shortcut: "Mod-Alt-c",
      isActive: ({ editor }) => editor.isActive("callout"),
      menu: TONES.map((tone) => ({
        label: `callout.${tone}`,
        command: ["callout", tone],
        isActive: ({ editor }) => editor.isActive("callout", { tone }),
      })),
    },
  },

  messages: {
    en: { callout: "Callout", "callout.info": "Note", "callout.warning": "Warning", "callout.success": "Tip" },
  },

  styles: `
    .callout { margin: 0 0 .75em; padding: 12px 16px; border-radius: 8px; background: #e3edfd; color: #0a2a5e }
    .callout-warning { background: #fdecc8; color: #5c3b00 }
    .callout-success { background: #d9f2e1; color: #0c4a24 }
    .callout > :last-child { margin-bottom: 0 }`,
});
