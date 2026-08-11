import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist");

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(resolve(root, "static"), output, { recursive: true });

await build({
  entryPoints: {
    content: resolve(root, "src/content.ts"),
    popup: resolve(root, "src/popup.ts"),
    "service-worker": resolve(root, "src/service-worker.ts"),
  },
  outdir: output,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome120",
  sourcemap: false,
  minify: true,
  legalComments: "none",
});

console.log(`Built extension at ${output}`);
