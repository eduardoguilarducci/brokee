#!/usr/bin/env node
/**
 * Warm Intelligence — prevent unauthorized hardcoded colors in UI sources.
 * Allowed: design-system token files, theme-boot, docs, this script, node_modules, dist.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ALLOW_PATH_FRAGMENTS = [
  `${path.sep}src${path.sep}design-system${path.sep}`,
  `${path.sep}docs${path.sep}`,
  `${path.sep}scripts${path.sep}lint-design-system.mjs`,
  `${path.sep}public${path.sep}theme-boot.js`,
  `${path.sep}node_modules${path.sep}`,
  `${path.sep}dist${path.sep}`,
  `${path.sep}dist-electron${path.sep}`,
];

const SCAN_ROOTS = ["src", "electron", "index.html"];
const EXTENSIONS = new Set([".css", ".ts", ".tsx", ".js", ".jsx", ".html", ".mjs"]);

/** Hex colors that are not short CSS keyword-like; allow transparent via separate check. */
const HEX_RE = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const RGB_RE = /\brgba?\(\s*[\d.]+/g;

/** Electron transparent window requirement + neutral white/black alpha overlays in CSS are gated. */
const ALLOWED_INLINE = new Set([
  "#00000000",
  "#fff",
  "#ffffff",
  "#000",
  "#000000",
]);

function isAllowedFile(filePath) {
  const normalized = filePath;
  return ALLOW_PATH_FRAGMENTS.some((frag) => normalized.includes(frag));
}

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name === "node_modules" || name === "dist" || name === "dist-electron") continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (EXTENSIONS.has(path.extname(name))) out.push(full);
  }
  return out;
}

function lineNumber(source, index) {
  return source.slice(0, index).split(/\n/).length;
}

const violations = [];

for (const rel of SCAN_ROOTS) {
  const abs = path.join(root, rel);
  const files = statSync(abs).isDirectory() ? walk(abs) : [abs];
  for (const file of files) {
    if (isAllowedFile(file)) continue;
    const source = readFileSync(file, "utf8");
    const relative = path.relative(root, file);

    for (const match of source.matchAll(HEX_RE)) {
      const value = match[0].toLowerCase();
      if (ALLOWED_INLINE.has(value)) continue;
      // Allow pure white/black with alpha channel forms already covered; skip CSS var fallbacks none.
      violations.push({
        file: relative,
        line: lineNumber(source, match.index ?? 0),
        value: match[0],
        kind: "hex",
      });
    }

    for (const match of source.matchAll(RGB_RE)) {
      const snippet = source.slice(match.index, (match.index ?? 0) + 48).split("\n")[0];
      // Allow rgba(255,255,255,*) and rgba(0,0,0,*) for shine/shadow overlays only when clearly neutral.
      if (/rgba?\(\s*255\s*,\s*255\s*,\s*255\b/.test(snippet)) continue;
      if (/rgba?\(\s*0\s*,\s*0\s*,\s*0\b/.test(snippet)) continue;
      violations.push({
        file: relative,
        line: lineNumber(source, match.index ?? 0),
        value: snippet.trim(),
        kind: "rgb",
      });
    }
  }
}

if (violations.length) {
  console.error(`Design System lint failed: ${violations.length} unauthorized color(s)\n`);
  for (const v of violations.slice(0, 80)) {
    console.error(`  ${v.file}:${v.line}  [${v.kind}]  ${v.value}`);
  }
  if (violations.length > 80) {
    console.error(`  … and ${violations.length - 80} more`);
  }
  console.error("\nMove colors into src/design-system/tokens.css or themes.css.");
  process.exit(1);
}

console.log("Design System lint passed — no unauthorized hardcoded colors.");
