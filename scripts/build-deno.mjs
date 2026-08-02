/**
 * Generates the `deno/` tree from `src/`.
 *
 * Supabase Edge Functions run Deno, which resolves relative specifiers
 * literally: `./config.js` does not fall back to `./config.ts`. The Node build
 * needs the opposite — `tsc` emits specifiers verbatim and Node ESM refuses
 * extensionless paths — so `src/` is written with `.js` extensions and this
 * script produces the `.ts` twin.
 *
 * Edge functions import the result straight from the tag tarball URL, e.g.
 * https://raw.githubusercontent.com/PynkStudio/pynkstudio-newsletterapp/v0.1.0/deno/core/index.ts
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const srcDir = join(root, "src");
const outDir = join(root, "deno");

/** Rewrites `from "./x.js"` / `import("./x.js")` into the `.ts` twin. */
const rewriteSpecifiers = (source) =>
  source.replace(
    /(from\s+|import\s*\(\s*)(["'])(\.\.?\/[^"']+)\.js\2/g,
    (_, prefix, quote, path) => `${prefix}${quote}${path}.ts${quote}`,
  );

const isTestPath = (path) =>
  path.includes("__tests__") || path.endsWith(".test.ts");

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(path);
    } else {
      yield path;
    }
  }
}

await rm(outDir, { recursive: true, force: true });

let written = 0;
for await (const path of walk(srcDir)) {
  const rel = relative(srcDir, path);
  if (isTestPath(rel)) continue;

  const target = join(outDir, rel);
  await mkdir(dirname(target), { recursive: true });

  if (path.endsWith(".ts")) {
    await writeFile(target, rewriteSpecifiers(await readFile(path, "utf8")));
  } else {
    await cp(path, target);
  }
  written += 1;
}

console.log(`deno/: ${written} files generated from src/`);
