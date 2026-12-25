import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { open } from "./browser.mjs";

let env, page;
before(async () => (env = await open()));
after(() => env.close());
beforeEach(async () => {
  await page?.close();
  page = await env.page();
  page.setDefaultTimeout(5000);
});
const start = (content = "", options = "{}") => page.evaluate(([content, options]) => {
  window.editor = Kalami.createEditor({ element: host, content, ...(0, eval)(`(${options})`) });
  editor.focus();
}, [content, options]);
const html = () => page.evaluate(() => editor.getHTML());
const paste = (data) => page.evaluate((data) => {
  const t = new DataTransfer();
  for (const [k, v] of Object.entries(data)) t.setData(k, v);
  editor.view.dom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: t, bubbles: true, cancelable: true }));
}, data);

const PAIRS = {
  "# T\n\na **b** *c* ~~d~~ `e` [f](https://a.ge)": '<h1>T</h1><p>a <strong>b</strong> <em>c</em> <s>d</s> <code>e</code> <a href="https://a.ge">f</a></p>',
  "- a\n  - b\n- c\n\n3. x\n4. y": '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol start="3"><li>x</li><li>y</li></ol>',
  "```js\na < b\n\n  c\n```\n\n> q\n\n---": '<pre><code class="language-js">a &lt; b\n\n  c</code></pre><blockquote><p>q</p></blockquote><hr>',
  "| a | b |\n| --- | --- |\n| **1** | x\\|y |": "<table><tbody><tr><th>a</th><th>b</th></tr><tr><td><strong>1</strong></td><td>x|y</td></tr></tbody></table>",
  "- [x] done\n- [ ] open": "<ul><li>[x] done</li><li>[ ] open</li></ul>",
  "a\\\nb ![i](https://a.ge/i.png)": '<p>a<br>b <img src="https://a.ge/i.png" alt="i"></p>',
  "1\\. no list \\*x\\* a\\_b": "<p>1. no list *x* a_b</p>",
};
test("Markdown and HTML convert into each other", async () => {
  await start();
  for (const [md, expected] of Object.entries(PAIRS)) {
    assert.equal(await page.evaluate((m) => editor.setMarkdown(m).getHTML(), md), expected);
    assert.equal(await page.evaluate(() => editor.getMarkdown()), md);
  }
});

test("what Markdown cannot express survives as HTML", async () => {
  await start("", "{ extraPlugins: [Kalami.googleAnalytics(), Kalami.googleCalendar({ load: () => [] })] }");
  for (const input of [
    '<h2 style="text-align: center;">c</h2><p style="text-align: right;">a <strong>b</strong></p><p>end</p>',
    '<p><u>u</u> x<sup>2</sup> <span style="color: rgb(255, 0, 0);">red <strong>b</strong></span></p>',
    '<p><a href="https://a.ge" target="_blank" rel="noopener noreferrer">l</a> <a href="https://a.ge" data-ga-event="sign_up">m</a></p>',
    '<table><tbody><tr><td colspan="2">a</td></tr><tr><td>b</td><td>c</td></tr></tbody></table>',
    '<p><img src="https://a.ge/i.png" alt="" width="40"></p>',
    '<div data-calendar-event="1" class="kal-event"><strong>T</strong><time datetime="2026-01-01">Jan 1</time></div><p>x</p>',
  ]) {
    const out = await page.evaluate((i) => {
      editor.setHTML(i);
      return editor.setMarkdown(editor.getMarkdown()).getHTML();
    }, input);
    assert.equal(out, input);
  }
  await page.evaluate(() => { editor.setHTML("<p>a</p>"); editor.exec("icon", "star"); });
  const icon = await html();
  assert.equal(await page.evaluate(() => editor.setMarkdown(editor.getMarkdown()).getHTML()), icon);
});

test("dangerous Markdown is cleaned", async () => {
  await start();
  await page.evaluate(() => editor.setMarkdown("[a](javascript:x=1) <img src=\"x\" onerror=\"x=1\"> <script>x=1</script>"));
  assert.doesNotMatch(await html(), /javascript|onerror|script/);
});

test("pasting: Markdown converts, plain text, HTML and Shift do not", async () => {
  await start();
  await paste({ "text/plain": "## Plan\n\n- one\n- two" });
  assert.equal(await html(), "<h2>Plan</h2><ul><li>one</li><li>two</li></ul>");
  for (const [data, expected] of [
    [{ "text/plain": "5 * 3 - 2 # no" }, "<p>5 * 3 - 2 # no</p>"],
    [{ "text/plain": "**a**", "text/html": "<i>b</i>" }, "<p><em>b</em></p>"],
  ]) {
    await page.evaluate(() => editor.setHTML(""));
    await paste(data);
    assert.equal(await html(), expected);
  }
  await page.evaluate(() => {
    editor.setHTML("");
    editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "V", keyCode: 86, shiftKey: true, ctrlKey: true, bubbles: true }));
  });
  await paste({ "text/plain": "**a**" });
  assert.equal(await html(), "<p>**a**</p>");
});

test("Markdown view, initial option, plugin rules, missing plugin", async () => {
  await start("", `{ markdown: "# Hi", extraPlugins: [{ name: "r", markdown: { bold: { filter: ["strong"], replacement: (c) => "__" + c + "__" } } }] }`);
  assert.equal(await html(), "<h1>Hi</h1>");
  await page.click("[data-name=markdown]");
  assert.equal(await page.inputValue(".kal-source"), "# Hi");
  await page.fill(".kal-source", "new **text**");
  assert.equal(await html(), "<p>new <strong>text</strong></p>");
  assert.equal(await page.evaluate(() => editor.getMarkdown()), "new __text__");
  await page.click("[data-name=markdown]");
  assert.ok(await page.isVisible(".kal-content"));
  await page.evaluate(() => editor.remove("markdown"));
  assert.match(await page.evaluate(() => { try { editor.getMarkdown(); } catch (e) { return e.message; } }), /not installed/);
  assert.deepEqual(page.problems, []);
});

test("the interface is English whatever the language of the page", async () => {
  await page.evaluate(() => (document.documentElement.lang = "ka"));
  await start();
  assert.equal(await page.getAttribute("[data-name=bold]", "aria-label"), "Bold");
});
