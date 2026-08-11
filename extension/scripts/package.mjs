import archiver from "archiver";
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
await new Promise((resolvePromise, rejectPromise) => {
  const child = spawn(process.execPath, [resolve(root, "scripts/build.mjs")], {
    stdio: "inherit",
  });
  child.on("exit", (code) =>
    code === 0
      ? resolvePromise()
      : rejectPromise(new Error(`build exited ${code}`)),
  );
});

const release = resolve(root, "release");
await mkdir(release, { recursive: true });
const archive = archiver("zip", { zlib: { level: 9 } });
archive.directory(resolve(root, "dist"), false);
archive.finalize();
await pipeline(
  archive,
  createWriteStream(resolve(release, "amazon-product-scraper.zip")),
);
console.log(`Packaged ${resolve(release, "amazon-product-scraper.zip")}`);
