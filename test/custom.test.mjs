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
const button = (name) => page.click(`.kal-btn[data-name=${name}]`);

test("toolbar icons: markup, registry name, image, CSS class, replaced built-in", async () => {
  await start("", `{ icons: { italic: '<svg id="mine"></svg>' }, extraPlugins: [{ name: "x", icons: { zap: '<svg id="zap"></svg>' }, toolbar: {
    a: { label: "A", icon: "zap" }, b: { label: "B", icon: '<svg id="raw"></svg>' },
    c: { label: "C", icon: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" }, d: { label: "D", icon: "fa-solid fa-star" } } }] }`);
  for (const s of ["[data-name=italic] #mine", "[data-name=a] #zap", "[data-name=b] #raw", "[data-name=c] img", "[data-name=d] i.fa-solid.fa-star", "[data-name=bold] svg"])
    assert.equal(await page.locator(s).count(), 1, s);
});

test("icons in the text: pick, search, round trip, unknown names refused", async () => {
  await start("<p>a</p>");
  await page.keyboard.press("End");
  await button("icon");
  await page.fill(".kal-pop .kal-filter", "hear");
  assert.equal(await page.locator(".kal-icons button").count(), 1);
  await page.click(".kal-icons button");
  const out = await html();
  assert.match(out, /^<p>a<span class="kal-icon" data-icon="heart"><svg [^]*<\/svg><\/span><\/p>$/);
  await page.evaluate((h) => editor.setHTML(h), out);
  assert.equal(await html(), out);
  await page.evaluate(() => editor.setHTML('<p>b<span data-icon="constructor"><svg onload="1"></svg></span></p>'));
  assert.equal(await html(), "<p>b</p>");
  assert.deepEqual(page.problems, []);
});

test("modal: fields, validation, select from a promise", async () => {
  await start("<p>a</p>");
  await page.evaluate(() => {
    window.result = "open";
    editor.ui.modal({
      title: "Ask", validate: (v) => (v.name ? null : "Name is missing"),
      fields: [{ name: "name", label: "Name" }, { name: "note", label: "Note", type: "textarea" }, { name: "kind", label: "Kind", type: "select", value: "b", options: Promise.resolve(["a", { value: "b", label: "Bee" }]) }],
    }).then((v) => (window.result = v));
  });
  await page.click("dialog .kal-primary");
  assert.equal(await page.textContent("dialog [role=alert]"), "Name is missing");
  await page.fill("dialog [name=name]", "N");
  await page.click("dialog .kal-primary");
  // Browsers report a closed dialog a moment later.
  await page.waitForFunction(() => window.result !== "open");
  assert.deepEqual(await page.evaluate(() => result), { name: "N", note: "", kind: "b" });
  assert.equal(await page.locator("dialog").count(), 0);
  // The cursor is back in the text.
  await page.keyboard.type("x");
  assert.equal(await html(), "<p>xa</p>");
});

test("modal: own content, buttons, Escape in full screen, backdrop, destroy", async () => {
  await start("<p>a</p>");
  await button("fullscreen");
  const show = () => page.evaluate(() => {
    window.result = "open";
    editor.ui.modal({
      title: "Own", content: (close) => Object.assign(document.createElement("button"), { id: "own", type: "button", textContent: "own", onclick: () => close(5) }),
      buttons: [{ label: "Yes", value: true, primary: true }],
    }).then((v) => (window.result = v));
  });
  const result = () => page.waitForFunction(() => window.result !== "open").then(() => page.evaluate(() => window.result));
  await show();
  await page.click("#own");
  assert.equal(await result(), 5);
  await show();
  await page.click("dialog .kal-primary");
  assert.equal(await result(), true);
  await show();
  await page.keyboard.press("Escape");
  assert.equal(await result(), null);
  assert.equal(await page.locator(".kal-full").count(), 1);
  await show();
  await page.mouse.click(3, 3);
  assert.equal(await result(), null);
  await show();
  await page.evaluate(() => editor.destroy());
  assert.equal(await result(), null);
  assert.deepEqual(page.problems, []);
});

test("dropdown: loading, search, insert, failure", async () => {
  await start("<p>a</p>", `{ extraPlugins: [
    Kalami.dropdown({ name: "people", label: "People", icon: "bold", search: true, items: () => new Promise((ok) => (window.ok = ok)) }),
    Kalami.dropdown({ name: "broken", label: "Broken", items: async () => { throw new Error("offline"); } }),
    Kalami.dropdown({ name: "plain", label: "Plain", items: [{ label: "one", value: 1 }], onSelect: (i) => (window.got = i.value) }) ] }`);
  await page.keyboard.press("End");
  await button("people");
  assert.equal(await page.textContent(".kal-note"), "Loading…");
  await page.evaluate(() => ok([{ label: "Nino", html: "<b>N</b>" }, { label: "Gio", description: "editor" }]));
  await page.waitForSelector(".kal-menu button");
  await page.keyboard.type("nin");
  assert.equal(await page.locator(".kal-menu button").count(), 1);
  await page.keyboard.press("Enter");
  assert.equal(await html(), "<p>a<strong>N</strong></p>");
  await button("plain");
  await page.click(".kal-menu button");
  assert.equal(await page.evaluate(() => got), 1);
  assert.deepEqual(page.problems, []);
  await button("broken");
  await page.waitForFunction(() => document.querySelector(".kal-note")?.textContent === "Could not load the list");
});

test("Google Calendar: request, dropdown, card, round trip", async () => {
  let asked;
  await page.route("https://www.googleapis.com/**", (route) => {
    asked = new URL(route.request().url());
    route.fulfill({ json: { items: [
      { id: "e1", summary: "Launch <b>", start: { dateTime: "2026-05-04T10:00:00Z" }, location: "Tbilisi", htmlLink: "https://calendar.google.com/x" },
      { id: "e2", summary: "Holiday", start: { date: "2026-05-26" } }] } });
  });
  await start("<p></p>", `{ locale: "en", extraPlugins: [Kalami.googleCalendar({ load: Kalami.googleCalendarLoader({ calendarId: "a@b.c", apiKey: "K" }) })] }`);
  await button("googleCalendar");
  await page.click(".kal-menu >> text=Launch");
  assert.equal(asked.pathname, "/calendar/v3/calendars/a%40b.c/events");
  assert.deepEqual(["singleEvents", "orderBy", "key"].map((k) => asked.searchParams.get(k)), ["true", "startTime", "K"]);
  const out = await html();
  assert.match(out, /<div data-calendar-event="e1" class="kal-event"><a href="https:\/\/calendar.google.com\/x"[^>]*><strong>Launch &lt;b&gt;<\/strong><\/a><time datetime="2026-05-04T10:00:00Z">May 4, 2026.*<\/time><span>Tbilisi<\/span><\/div>/);
  await page.evaluate((h) => editor.setHTML(h), out);
  assert.equal(await html(), out);
  await button("googleCalendar");
  assert.match(await page.textContent(".kal-menu button:has-text(\"Holiday\")"), /May 26, 2026/);
});

test("Google Analytics: preset, custom event, kept when the link is edited, tracking", async () => {
  await start('<p>x <a href="https://a.ge">link</a></p>', `{ extraPlugins: [Kalami.googleAnalytics()] }`);
  await page.waitForFunction(() => document.querySelector("[data-name=googleAnalytics]").disabled);
  await page.evaluate(() => editor.view.dispatch(editor.view.state.tr.setSelection(Kalami.pm.state.TextSelection.create(editor.view.state.doc, 5))));
  await page.waitForFunction(() => !document.querySelector("[data-name=googleAnalytics]").disabled);
  await button("googleAnalytics");
  await page.click(".kal-menu >> text=sign_up");
  assert.equal(await html(), '<p>x <a href="https://a.ge" data-ga-event="sign_up">link</a></p>');
  await button("googleAnalytics");
  await page.click(".kal-menu >> text=Custom event");
  await page.fill("dialog [name=name]", "bad name");
  await page.click("dialog .kal-primary");
  assert.ok(await page.isVisible("dialog [role=alert]"));
  await page.fill("dialog [name=name]", "buy");
  await page.fill("dialog [name=params]", '{"value": 10}');
  await page.click("dialog .kal-primary");
  await page.waitForFunction(() => !document.querySelector("dialog") && /buy/.test(editor.getHTML()));
  await page.evaluate(() => editor.exec("setLink", { href: "https://b.ge" }));
  const out = await html();
  assert.equal(out, '<p>x <a href="https://b.ge" data-ga-event="buy" data-ga-params="{&quot;value&quot;:10}">link</a></p>');
  assert.deepEqual(await page.evaluate((h) => {
    editor.setHTML(h);
    const sent = [];
    window.gtag = (...a) => sent.push(a);
    const div = document.body.appendChild(document.createElement("div"));
    div.innerHTML = editor.getHTML();
    div.addEventListener("click", (e) => e.preventDefault());
    const stop = Kalami.trackGoogleEvents(div);
    div.querySelector("a").click();
    stop();
    div.querySelector("a").click();
    return sent;
  }, out), [["event", "buy", { value: 10 }]]);
  await page.evaluate(() => { editor.focus(); editor.view.dispatch(editor.view.state.tr.setSelection(Kalami.pm.state.TextSelection.create(editor.view.state.doc, 5))); editor.exec("analyticsEvent", null); });
  assert.equal(await html(), '<p>x <a href="https://b.ge">link</a></p>');
});
