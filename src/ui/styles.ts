/** Adds styles to the document or shadow root the editor lives in. The same id replaces its earlier text. */
export function installStyles(near: HTMLElement, id: string, css: string = coreStyles, nonce?: string) {
  const root = near.getRootNode();
  const parent = root instanceof ShadowRoot ? root : document.head;
  let el = [...parent.querySelectorAll<HTMLStyleElement>("style[data-kalami]")].find((s) => s.dataset.kalami === id);
  if (!el) {
    el = document.createElement("style");
    el.dataset.kalami = id;
    if (nonce) el.nonce = nonce;
    parent.append(el);
  }
  if (el.textContent !== css) el.textContent = css;
}

export const coreStyles = `
.kal {
  --kal-accent: light-dark(#0b57d0, #8ab4f8);
  --kal-bg: light-dark(#fff, #1b1c1f);
  --kal-bar: light-dark(#f6f7f8, #242529);
  --kal-text: light-dark(#1c1d20, #e8e8ea);
  --kal-muted: light-dark(#5d626b, #a4a8b0);
  --kal-border: light-dark(#d5d8dd, #3c3e44);
  --kal-hover: light-dark(#e6e8ec, #33353b);
  --kal-active: light-dark(#d5e3fc, #2c4266);
  --kal-soft: light-dark(#f1f2f4, #2a2b30);
  --kal-radius: 8px;
  --kal-font: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Georgian", sans-serif;
  --kal-min-height: 220px;
  --kal-max-height: none;
  color-scheme: light;
  position: relative; display: flex; flex-direction: column; box-sizing: border-box; min-width: 0;
  border: 1px solid var(--kal-border); border-radius: var(--kal-radius);
  background: var(--kal-bg); color: var(--kal-text); font: 16px/1.6 var(--kal-font); text-align: start;
}
.kal[data-theme=dark] { color-scheme: dark }
.kal[data-theme=auto] { color-scheme: light dark }
.kal *, .kal *::before, .kal *::after { box-sizing: border-box }
.kal:focus-within { border-color: var(--kal-accent) }
.kal-toolbar { display: flex; flex-wrap: wrap; gap: 2px 0; padding: 4px; background: var(--kal-bar);
  border-bottom: 1px solid var(--kal-border); border-radius: var(--kal-radius) var(--kal-radius) 0 0;
  position: sticky; top: var(--kal-sticky-top, 0); z-index: 3 }
.kal-toolbar:empty, .kal-readonly > .kal-toolbar { display: none }
.kal-group { display: flex; flex-wrap: wrap; gap: 2px; padding: 0 4px; border-inline-end: 1px solid var(--kal-border) }
.kal-group:last-child { border: 0 }
.kal button { font: inherit; color: inherit; margin: 0 }
.kal-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 32px; height: 32px;
  padding: 0 6px; border: 0; border-radius: 6px; background: none; cursor: pointer; line-height: 1 }
.kal .kal-btn { font-size: 14px }
.kal-btn-text { max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.4 }
.kal-btn-menu::after { content: ""; border: 4px solid transparent; border-top-color: currentColor; margin-top: 4px; opacity: .7 }
.kal-btn:hover:not(:disabled) { background: var(--kal-hover) }
.kal-btn[aria-pressed=true], .kal-btn[aria-expanded=true] { background: var(--kal-active) }
.kal-btn:disabled { opacity: .38; cursor: default }
.kal :is(button, input, select, .kal-form textarea):focus-visible { outline: 2px solid var(--kal-accent); outline-offset: 1px }
.kal-body { flex: 1; min-height: 0; overflow: auto; max-height: var(--kal-max-height); display: flex; flex-direction: column }
.kal-bottom { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 4px 12px; border-top: 1px solid var(--kal-border);
  font-size: 13px; color: var(--kal-muted) }
.kal-bottom:empty { display: none }
.kal-notice { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); z-index: 6; padding: 8px 14px;
  border-radius: 6px; background: var(--kal-text); color: var(--kal-bg); font-size: 14px }

.kal-pop { position: absolute; z-index: 5; max-width: calc(100% - 8px); max-height: 340px; overflow: auto; padding: 6px;
  background: var(--kal-bg); border: 1px solid var(--kal-border); border-radius: 8px; box-shadow: 0 6px 24px rgb(0 0 0 / .18); font-size: 14px }
.kal-menu { display: grid; min-width: 180px }
.kal-menu button { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border: 0; border-radius: 5px; background: none;
  text-align: start; cursor: pointer; line-height: 1.4 }
.kal-menu button:hover:not(:disabled), .kal-menu button:focus { background: var(--kal-hover) }
.kal-menu button[aria-checked=true] { background: var(--kal-active) }
.kal-menu button:disabled { opacity: .4; cursor: default }
.kal-menu small { display: block; color: var(--kal-muted); font-size: 13px }
.kal-note { margin: 0; padding: 8px 10px; color: var(--kal-muted) }
.kal-filter { margin-bottom: 6px }
.kal-icon-box { display: inline-flex; flex: none; align-items: center; justify-content: center; min-width: 18px; height: 18px }
.kal-icon-box > :is(svg, img) { width: 18px; height: 18px }
.kal-modal { width: 480px; max-width: calc(100vw - 24px); max-height: calc(100dvh - 24px); margin: auto; padding: 18px 20px; overflow: auto;
  color: var(--kal-text); background: var(--kal-bg); border: 1px solid var(--kal-border); border-radius: 12px; box-shadow: 0 16px 50px rgb(0 0 0 / .3); font-size: 15px }
.kal-modal-small { width: 340px } .kal-modal-large { width: 860px }
.kal-modal::backdrop { background: rgb(10 12 20 / .5) }
.kal-modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px }
.kal-modal-title { font-weight: 700; font-size: 19px; line-height: 1.3 }
.kal .kal-modal-head .kal-btn { font-size: 22px }
.kal-modal .kal-form { width: auto; padding: 0 }
.kal-modal > .kal-actions { margin-top: 16px }
.kal-form { display: grid; gap: 10px; width: 300px; max-width: 100%; padding: 6px }
.kal-form label { display: grid; gap: 4px; color: var(--kal-muted) }
.kal-form label.kal-check { display: flex; align-items: center; gap: 8px; color: inherit }
.kal-form :is(input:not([type=checkbox]), select, textarea), .kal-filter { width: 100%; padding: 7px 9px; font: inherit; color: var(--kal-text); background: var(--kal-bg);
  border: 1px solid var(--kal-border); border-radius: 6px }
.kal-form p { margin: 0; color: light-dark(#b3261e, #f2b8b5) }
.kal-actions { display: flex; justify-content: flex-end; gap: 8px }
.kal-actions button { padding: 6px 12px; border: 1px solid var(--kal-border); border-radius: 6px; background: none; cursor: pointer }
.kal-actions .kal-primary { background: var(--kal-accent); border-color: var(--kal-accent); color: var(--kal-bg) }

.kal-content { flex: 1; min-height: var(--kal-min-height); padding: 14px 18px; outline: none; position: relative;
  white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; font-variant-ligatures: none }
.kal-content > :first-child { margin-top: 0 }
.kal-content p { margin: 0 0 .75em }
.kal-content :is(h1, h2, h3, h4, h5, h6) { margin: 1em 0 .4em; line-height: 1.25; font-weight: 700 }
.kal-content h1 { font-size: 2em } .kal-content h2 { font-size: 1.5em } .kal-content h3 { font-size: 1.25em }
.kal-content :is(h4, h5, h6) { font-size: 1em }
.kal-content a { color: var(--kal-accent); text-decoration: underline }
.kal-content :is(ul, ol) { margin: 0 0 .75em; padding-inline-start: 1.8em }
.kal-content li > p { margin: 0 0 .2em }
.kal-content blockquote { margin: 0 0 .75em; padding-inline-start: 1em; border-inline-start: 3px solid var(--kal-border); color: var(--kal-muted) }
.kal-content code { padding: .1em .35em; border-radius: 4px; background: var(--kal-soft); font: .9em ui-monospace, Menlo, Consolas, monospace }
.kal-content pre { margin: 0 0 .75em; padding: 12px 14px; border-radius: 6px; background: var(--kal-soft); overflow-x: auto; white-space: pre-wrap }
.kal-content pre code { padding: 0; background: none }
.kal-content hr { margin: 1.2em 0; border: 0; border-top: 2px solid var(--kal-border) }
.kal-content img { max-width: 100%; height: auto; vertical-align: bottom }
.kal-content .ProseMirror-selectednode { outline: 2px solid var(--kal-accent) }
.kal-content.ProseMirror-hideselection *::selection { background: transparent }
.kal-content.ProseMirror-hideselection { caret-color: transparent }
.ProseMirror-gapcursor { display: none; pointer-events: none; position: absolute }
.ProseMirror-gapcursor::after { content: ""; display: block; position: absolute; top: -2px; width: 20px; border-top: 1px solid var(--kal-text) }
.ProseMirror-focused .ProseMirror-gapcursor { display: block }
.kal-content img.ProseMirror-separator { display: inline !important; border: 0 !important; margin: 0 !important }
`;
