import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { bundle, open } from "./browser.mjs";

let env;
before(async () => (env = await open()));
after(() => env.close());

async function run(source, extra) {
  const page = await env.page({ library: false });
  await page.addScriptTag({ content: await bundle(source, extra) });
  await page.click(".kal-content");
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await page.waitForFunction(() => document.querySelector("#out").textContent === "<p>hi!</p>");
  // Typing must not move the cursor when the value comes back from the framework.
  await page.keyboard.type("?");
  await page.waitForFunction(() => document.querySelector("#out").textContent === "<p>hi!?</p>");
  await page.click("#set");
  await page.waitForFunction(() => document.querySelector(".kal-content").textContent === "set");
  assert.equal(await page.locator(".kal").count(), 1);
  assert.ok(await page.isVisible("[data-name=callout]"));
  await page.click("#gone");
  await page.waitForFunction(() => !document.querySelector(".kal"));
  assert.deepEqual(page.problems, []);
  await page.close();
}

test("React, in StrictMode", () => run(`
  import { StrictMode, useState } from "react";
  import { createRoot } from "react-dom/client";
  import { KalamiEditor } from "kalami-editor/react";
  import { callout } from "./examples/callout-plugin.js";
  function App() {
    const [html, set] = useState("<p>hi</p>");
    const [on, setOn] = useState(true);
    return <>{on && <KalamiEditor value={html} onChange={set} extraPlugins={[callout]} />}
      <pre id="out">{html}</pre><button id="set" onClick={() => set("<p>set</p>")} /><button id="gone" onClick={() => setOn(false)} /></>;
  }
  createRoot(document.getElementById("host")!).render(<StrictMode><App /></StrictMode>);`));

test("Vue", () => run(`
  import { createApp, h, ref } from "vue";
  import { KalamiEditor } from "kalami-editor/vue";
  import { callout } from "./examples/callout-plugin.js";
  createApp({ setup() {
    const html = ref("<p>hi</p>"), on = ref(true), editor = ref();
    return () => [on.value && h(KalamiEditor, { modelValue: html.value, "onUpdate:modelValue": (v) => (html.value = v), onReady: (e) => (editor.value = e), options: { extraPlugins: [callout] } }),
      h("pre", { id: "out" }, html.value), h("button", { id: "set", onClick: () => editor.value.setHTML("<p>set</p>") }), h("button", { id: "gone", onClick: () => (on.value = false) })];
  } }).mount("#host");`));

test("Angular, with ngModel", () => run(`
  import "zone.js";
  import "@angular/compiler";
  import { Component } from "@angular/core";
  import { FormsModule } from "@angular/forms";
  import { bootstrapApplication } from "@angular/platform-browser";
  import { KalamiEditorComponent } from "./examples/kalami-editor.component";
  import { callout } from "./examples/callout-plugin.js";
  @Component({ selector: "app-root", standalone: true, imports: [FormsModule, KalamiEditorComponent], template: \`
    @if (on) { <kalami-angular [(ngModel)]="html" [options]="options" /> }
    <pre id="out">{{ html }}</pre><button id="set" (click)="html = '<p>set</p>'"></button><button id="gone" (click)="on = false"></button>\` })
  class App { html = "<p>hi</p>"; on = true; options = { extraPlugins: [callout] }; }
  document.getElementById("host")!.append(document.createElement("app-root"));
  bootstrapApplication(App);`, { tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } } }));

test("loads on a server without a DOM", () => {
  for (const entry of ["", "/element", "/react", "/vue"]) {
    execFileSync(process.execPath, ["--input-type=module", "-e", `await import("kalami-editor${entry}")`], { cwd: new URL("..", import.meta.url) });
  }
});
