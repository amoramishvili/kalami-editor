import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { open } from "./browser.mjs";

let env, page;
before(async () => (env = await open()));
after(() => env.close());
beforeEach(async () => {
  await page?.close();
  page = await env.page();
});

const start = (content = "", options = "{}") => page.evaluate(([content, options]) => {
  window.editor = Kalami.createEditor({ element: host, content, ...(0, eval)(`(${options})`) });
  editor.focus();
}, [content, options]);
const html = () => page.evaluate(() => editor.getHTML());
const roundTrip = async (input, options) => {
  await start(input, options);
  return html();
};
const selectAll = () => page.keyboard.press("Control+a");
const button = (name) => page.click(`.kal-btn[data-name=${name}]`);

test("keeps the HTML it understands", async () => {
  for (const input of [
    "<p>a <strong>b</strong> <em>c</em> <u>d</u> <s>e</s> <code>f</code> x<sup>2</sup> y<sub>1</sub></p>",
    '<h1>T</h1><h2 style="text-align: center;">S</h2><p style="text-align: right;">r</p>',
    '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol start="3"><li>x</li></ol>',
    '<pre><code class="language-js">a  &lt; b\n  c</code></pre><hr><blockquote><p>q</p></blockquote>',
    '<p><a href="https://a.ge/?q=1" target="_blank" rel="noopener noreferrer">l</a><br>n</p>',
    '<p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="i" width="40"></p>',
    '<table><tbody><tr><th>h</th><th>i</th></tr><tr><td colspan="2">c</td></tr></tbody></table>',
    '<p><span style="color: rgb(255, 0, 0);">r</span><span style="font-size: 20px;">s</span></p>',
  ]) {
    await page.evaluate(() => window.editor?.destroy());
    assert.equal(await roundTrip(input), input);
  }
  assert.deepEqual(page.problems, []);
});

test("drops scripts, handlers and dangerous addresses", async () => {
  const out = await roundTrip(`<p onclick="hacked=1">a<script>hacked=1</script><img src=x onerror="hacked=1">
    <a href="java\nscript:hacked=1">b</a><a href=" javascript:hacked=1">c</a><span style="color:red;background:url(//x);">d</span></p>
    <iframe src="//x"></iframe><svg onload="hacked=1"></svg><p style="text-align:left;position:fixed">e</p>`);
  assert.doesNotMatch(out, /script|on\w+=|iframe|svg|url\(|position/i);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  await page.evaluate(() => editor.setJSON({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [
    { type: "link", attrs: { href: "javascript:1" } }, { type: "textColor", attrs: { value: "red;position:fixed" } }] }] }] }));
  assert.doesNotMatch(await html(), /javascript|position/);
});

test("double spaces and empty documents survive", async () => {
  await start();
  assert.equal(await html(), "");
  await page.keyboard.type("a  b");
  const out = await html();
  assert.equal(out, "<p>a &nbsp;b</p>");
  await page.evaluate((h) => editor.setHTML(h), out);
  assert.equal(await html(), out);
});

test("typing, shortcuts, typing shorthands and undo", async () => {
  await start();
  await page.keyboard.type("# Title");
  await page.keyboard.press("Enter");
  await page.keyboard.type("say **bold** and *it* and `co` ok");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- one");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("two");
  assert.equal(await html(), "<h1>Title</h1><p>say <strong>bold</strong> and <em>it</em> and <code>co</code> ok</p><ul><li>one<ul><li>two</li></ul></li></ul>");
  await page.evaluate(() => editor.setHTML("<p>x</p>"));
  await selectAll();
  await page.keyboard.press("Control+b");
  assert.equal(await html(), "<p><strong>x</strong></p>");
  await page.keyboard.press("Control+z");
  assert.equal(await html(), "<p>x</p>");
});

test("shortcuts work on a Georgian keyboard layout", async () => {
  await start("<p>ტექსტი</p>");
  await selectAll();
  await page.evaluate(() => editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "ბ", code: "KeyB", keyCode: 66, ctrlKey: true, bubbles: true, cancelable: true })));
  assert.equal(await html(), "<p><strong>ტექსტი</strong></p>");
});

test("toolbar buttons and menus", async () => {
  await start("<p>word</p>");
  await selectAll();
  await button("italic");
  await button("alignCenter");
  await button("textColor");
  await page.click(".kal-colors button[title='#1a73e8']");
  await button("blockType");
  await page.click(".kal-menu >> text=Heading 2");
  assert.equal(await html(), '<h2 style="text-align: center;"><span style="color: rgb(26, 115, 232);"><em>word</em></span></h2>');
  await page.waitForFunction(() => document.querySelector("[data-name=italic]").getAttribute("aria-pressed") === "true");
  await button("clearFormat");
  assert.equal(await html(), '<h2 style="text-align: center;">word</h2>');
  assert.deepEqual(page.problems, []);
});

test("links: form, bare domains, refusal", async () => {
  await start("<p>word</p>");
  await selectAll();
  await page.keyboard.press("Control+k");
  await page.fill(".kal-form [name=href]", "javascript:alert(1)");
  await page.keyboard.press("Enter");
  assert.ok(await page.isVisible(".kal-form p"));
  await page.fill(".kal-form [name=href]", "example.ge/x");
  await page.keyboard.press("Enter");
  assert.equal(await html(), '<p><a href="https://example.ge/x">word</a></p>');
  await page.evaluate(() => {
    editor.view.dispatch(editor.view.state.tr.setSelection(Kalami.pm.state.TextSelection.create(editor.view.state.doc, 3)));
    editor.exec("setLink", { href: "https://b.ge" });
  });
  assert.equal(await html(), '<p><a href="https://b.ge">word</a></p>');
  await page.evaluate(() => editor.exec("unsetLink"));
  assert.equal(await html(), "<p>word</p>");
});

test("placeholder shows only while the document is empty", async () => {
  await start("", `{ placeholder: "Write…" }`);
  assert.equal(await page.locator(".kal-placeholder").count(), 1);
  await page.keyboard.type("a");
  assert.equal(await page.locator(".kal-placeholder").count(), 0);
});

test("whole-document selection: lists toggle off, plugins see the view while drawing", async () => {
  await start("<p>a</p><p>b</p>", `{ extraPlugins: [{ name: "v", proseMirror: (ctx) => [new Kalami.pm.state.Plugin({
    props: { decorations: () => (window.sawView = !!ctx.view, null) } })] }] }`);
  assert.equal(await page.evaluate(() => sawView), true);
  await selectAll();
  await button("bulletList");
  assert.equal(await html(), "<ul><li>a</li><li>b</li></ul>");
  await button("orderedList");
  assert.equal(await html(), "<ol><li>a</li><li>b</li></ol>");
  await button("orderedList");
  assert.equal(await html(), "<p>a</p><p>b</p>");
});

test("tables: insert, move, add, remove", async () => {
  await start("<p>x</p>");
  await page.keyboard.press("End");
  await button("table");
  await page.click(".kal-grid button[aria-label='2 × 2']");
  await page.keyboard.type("a");
  await page.keyboard.press("Tab");
  await page.keyboard.type("b");
  assert.equal(await html(), "<p>x</p><table><tbody><tr><th>a</th><th>b</th></tr><tr><td></td><td></td></tr></tbody></table><p></p>");
  await button("table");
  await page.click(".kal-menu >> text=Column right");
  assert.equal(await page.locator(".kal-content th").count(), 3);
  await page.evaluate(() => editor.exec("deleteTable"));
  assert.doesNotMatch(await html(), /table/);
});

test("images: upload service, position kept during upload, errors reported", async () => {
  await start("<p>ab</p>", `{ services: { uploadImage: () => new Promise((ok, no) => { window.ok = ok; window.no = no }) } }`);
  const paste = () => page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["x"], "a.png", { type: "image/png" }));
    editor.view.dispatch(editor.view.state.tr.setSelection(Kalami.pm.state.TextSelection.create(editor.view.state.doc, 2)));
    editor.view.dom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await paste();
  await page.evaluate(() => {
    editor.view.dispatch(editor.view.state.tr.insertText("__", 1));
    ok("https://cdn.example/a.png");
  });
  await page.waitForFunction(() => /img/.test(editor.getHTML()));
  assert.equal(await html(), '<p>__a<img src="https://cdn.example/a.png" alt="">b</p>');
  await paste();
  await page.evaluate(() => no(new Error("offline")));
  await page.waitForSelector(".kal-notice");
});

test("HTML source view writes back as you type", async () => {
  await start("<p>a</p><p>b</p>");
  await button("source");
  assert.equal(await page.inputValue(".kal-source"), "<p>a</p>\n<p>b</p>");
  await page.fill(".kal-source", "<p>new</p>");
  assert.equal(await html(), "<p>new</p>");
  assert.ok(await page.isDisabled("[data-name=bold]"));
  await button("source");
  assert.ok(await page.isVisible(".kal-content"));
  await page.waitForFunction(() => !document.querySelector("[data-name=bold]").disabled);
});

test("a plugin can be added to and removed from a running editor", async () => {
  await start("<p>keep <strong>me</strong></p>");
  await page.evaluate(() => editor.use({
    name: "box",
    nodes: { box: { content: "block+", group: "block", parseDOM: [{ tag: "div.box" }], toDOM: () => ["div", { class: "box" }, 0] } },
    commands: { box: () => (s, d) => Kalami.pm.commands.wrapIn(s.schema.nodes.box)(s, d) },
    shortcuts: { "Mod-b": "box" },
    toolbar: { box: { label: "Box", command: "box" } },
    setup: ({ on, provide, mount }) => {
      window.changes = 0;
      on("change", () => window.changes++);
      provide("boxes", 7);
      mount("bottom", Object.assign(document.createElement("i"), { id: "badge" }));
      return () => (window.cleaned = true);
    },
  }));
  // Its shortcut wins over the built-in one.
  await page.keyboard.press("Control+b");
  assert.equal(await html(), '<div class="box"><p>keep <strong>me</strong></p></div>');
  assert.deepEqual(await page.evaluate(() => [changes, editor.service("boxes"), !!document.querySelector("#badge")]), [1, 7, true]);
  await page.evaluate(() => editor.remove("box"));
  assert.equal(await html(), "<p>keep <strong>me</strong></p>");
  assert.deepEqual(await page.evaluate(() => [cleaned, editor.service("boxes"), !!document.querySelector("#badge"), !!document.querySelector("[data-name=box]"), editor.can("box")]),
    [true, null, false, false, false].map((v, i) => (i === 1 ? undefined : v)));
  await page.keyboard.type("!");
  assert.match(await html(), /!/);
  assert.deepEqual(page.problems, []);
});

test("undo history survives plugins that do not change the schema", async () => {
  await start("<p>a</p>");
  await page.keyboard.press("End");
  await page.keyboard.type("b");
  await page.evaluate(() => editor.use({ name: "x", commands: { hi: () => (s, d) => (d?.(s.tr.insertText("hi")), true) } }));
  await page.keyboard.press("Control+z");
  assert.equal(await html(), "<p>a</p>");
  assert.equal(await page.evaluate(() => editor.exec("hi")), true);
});

test("a broken plugin changes nothing", async () => {
  await start("<p>a</p>");
  const errors = await page.evaluate(() => [
    { name: "bad", nodes: { bad: { content: "nothing+", group: "block" } } },
    { name: "needy", requires: ["ghost"] },
    { name: "thrower", commands: () => { throw new Error("boom"); } },
  ].map((p) => {
    try { editor.use(p); } catch (e) { return e.message; }
  }));
  assert.ok(errors.every(Boolean), JSON.stringify(errors));
  assert.match(errors[1], /requires "ghost"/);
  assert.equal(await page.evaluate(() => editor.has("bad") || editor.has("needy") || editor.has("thrower")), false);
  await page.keyboard.type("z");
  assert.match(await html(), /z/);
});

test("intercept, attributes, extend and HTML hooks", async () => {
  await start('<p id="k">a</p>', `{ extraPlugins: [{
    name: "mix",
    attributes: [{ types: ["paragraph"], attrs: { id: { parse: (el) => el.id || null, render: (v) => v && { id: v } } } }],
    extend: { bold: (spec) => ({ ...spec, toDOM: () => ["b", 0] }) },
    intercept: { bold: (next) => (...args) => (state, dispatch, view) => { if (dispatch) window.seen = true; return next(...args)(state, dispatch, view); },
                 italic: () => () => () => false },
    html: { output: (root) => root.querySelectorAll("p").forEach((p) => (p.dataset.out = "1")) },
  }] }`);
  await selectAll();
  await page.keyboard.press("Control+b");
  assert.equal(await html(), '<p id="k" data-out="1"><b>a</b></p>');
  assert.equal(await page.evaluate(() => seen), true);
  await page.waitForFunction(() => document.querySelector("[data-name=italic]").disabled);
});

test("toolbar layout, locale and custom messages", async () => {
  await start("", `{ toolbar: "italic bold | undo", locale: "ka", messages: { ka: { bold: "სქელი" } } }`);
  const names = () => page.$$eval(".kal-btn", (b) => b.map((x) => x.dataset.name));
  assert.deepEqual(await names(), ["italic", "bold", "undo"]);
  assert.equal(await page.getAttribute("[data-name=bold]", "aria-label"), "სქელი");
  assert.equal(await page.getAttribute("[data-name=italic]", "aria-label"), "დახრილი");
});

test("textarea in a form, read-only mode, destroy", async () => {
  await page.evaluate(() => {
    host.innerHTML = '<form><textarea name="t">&lt;p&gt;a&lt;/p&gt;</textarea></form>';
    window.editor = Kalami.createEditor({ element: host.querySelector("textarea") });
    editor.setHTML("<p>b</p>");
  });
  assert.equal(await page.evaluate(() => new FormData(host.firstChild).get("t")), "<p>b</p>");
  await page.evaluate(() => editor.setEditable(false));
  assert.equal(await page.getAttribute(".kal-content", "contenteditable"), "false");
  await page.evaluate(() => editor.destroy());
  assert.ok(await page.isVisible("textarea"));
  assert.equal(await page.locator(".kal").count(), 0);
});

test("web component: attributes, form value, events, moving, shadow DOM", async () => {
  await page.evaluate(() => {
    host.innerHTML = '<form><kalami-editor name="c" value="<p>a</p>" toolbar="bold"></kalami-editor></form><section></section>';
    window.el = host.querySelector("kalami-editor");
    window.got = [];
    el.addEventListener("change", (e) => got.push(e.detail.html));
    window.form = host.firstChild;
  });
  await page.click("kalami-editor .kal-content");
  await page.keyboard.press("End");
  await page.keyboard.type("b");
  assert.deepEqual(await page.evaluate(() => [got, new FormData(form).get("c"), el.value]), [["<p>ab</p>"], "<p>ab</p>", "<p>ab</p>"]);
  await page.evaluate(() => host.querySelector("section").append(el));
  assert.equal(await page.evaluate(() => el.editor.getHTML()), "<p>ab</p>");
  await page.evaluate(() => {
    const root = host.querySelector("section").attachShadow({ mode: "open" });
    root.append(el);
  });
  assert.equal(await page.evaluate(() => getComputedStyle(el.querySelector(".kal")).display), "flex");
  assert.deepEqual(page.problems, []);
});
