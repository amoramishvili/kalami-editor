import { build } from "esbuild";
import { rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
const common = { bundle: true, target: "es2022", logLevel: "info" };

// For npm: ProseMirror stays external, so an app never ends up with two copies.
await build({ ...common, format: "esm", packages: "external", external: ["kalami-editor"], outdir: "dist", sourcemap: true,
  entryPoints: { index: "src/index.ts", element: "src/adapters/element-auto.ts", react: "src/adapters/react.ts", vue: "src/adapters/vue.ts" } });

// For a <script> tag: one file with everything, as window.Kalami.
await build({ ...common, format: "iife", globalName: "Kalami", minify: true, outfile: "dist/kalami.global.js",
  entryPoints: ["src/global.ts"], alias: { "kalami-editor": "./src/index.ts" }, legalComments: "none",
  banner: { js: "/*! kalami-editor | MIT | includes ProseMirror (MIT), see THIRD-PARTY-LICENSES.txt */" } });
