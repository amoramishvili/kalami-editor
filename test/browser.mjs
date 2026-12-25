import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { build } from "esbuild";

/** Bundles a test app the way a user's bundler would, against the published entry points in dist/. */
export async function bundle(contents, extra = {}) {
  const out = await build({
    stdin: { contents, resolveDir: new URL("..", import.meta.url).pathname, loader: "tsx" },
    bundle: true, write: false, format: "iife", target: "es2022", logLevel: "error", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"', __VUE_OPTIONS_API__: "true", __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false" },
    ...extra,
  });
  return out.outputFiles[0].text;
}

export async function open() {
  const js = await readFile(new URL("../dist/kalami.global.js", import.meta.url));
  const server = createServer((req, res) => {
    if (req.url === "/kalami.js") res.setHeader("content-type", "text/javascript").end(js);
    else res.setHeader("content-type", "text/html").end('<!DOCTYPE html><html lang="en"><meta charset="utf-8"><body><div id="host"></div></body></html>');
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  const base = `http://127.0.0.1:${server.address().port}/`;
  return {
    async page({ library = true } = {}) {
      const page = await browser.newPage();
      page.problems = [];
      page.on("pageerror", (e) => page.problems.push(String(e)));
      page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && page.problems.push(m.text()));
      await page.goto(base);
      if (library) await page.addScriptTag({ url: "/kalami.js" });
      return page;
    },
    async close() {
      await browser.close();
      server.close();
    },
  };
}
