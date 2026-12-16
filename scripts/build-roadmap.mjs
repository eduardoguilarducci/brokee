#!/usr/bin/env node
/**
 * Builds docs/product/roadmap/index.html: a self-contained roadmap board.
 *
 * - roadmap.json is the canonical source; it is embedded in the page.
 * - Warm Intelligence tokens (tokens.css, themes.css) are inlined.
 * - No server, external library or network access is needed to render it.
 *
 * Usage:
 *   node scripts/build-roadmap.mjs          write index.html
 *   node scripts/build-roadmap.mjs --check  fail if index.html is out of date
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const p = (...parts) => path.join(root, ...parts);

const JSON_PATH = p("docs", "product", "roadmap", "roadmap.json");
const OUT_PATH = p("docs", "product", "roadmap", "index.html");
const TEMPLATE_PATH = p("scripts", "roadmap", "template.html");
const TOKEN_FILES = [p("src", "design-system", "tokens.css"), p("src", "design-system", "themes.css")];

const data = JSON.parse(readFileSync(JSON_PATH, "utf8"));
for (const key of ["title", "pillars", "outcomes", "horizons", "items", "experiments", "decisions", "scoring"]) {
  if (!(key in data)) throw new Error(`roadmap.json is missing "${key}"`);
}

// Safe inside <script type="application/json">: no "</script>" or "<!--" can appear.
const json = JSON.stringify(data, null, 2).replace(/</g, "\\u003c");

const tokens = TOKEN_FILES.map((f) => {
  const css = readFileSync(f, "utf8");
  if (/@import|url\(/.test(css)) throw new Error(`${path.relative(root, f)} references an external resource`);
  return `/* ${path.relative(root, f)} */\n${css}`;
}).join("\n");

const template = readFileSync(TEMPLATE_PATH, "utf8");
const html = template
  .replace("/*__DESIGN_TOKENS__*/", () => tokens)
  .replace("/*__ROADMAP_JSON__*/", () => json);

// The page must render offline: no external stylesheets, scripts, fetches or URLs.
const external = html.match(/<link\b|<script\b[^>]*\bsrc=|\bfetch\(|\bimport\(|https?:\/\//g);
if (external) throw new Error(`index.html would load external resources: ${[...new Set(external)].join(", ")}`);

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(OUT_PATH, "utf8");
  } catch {}
  if (current !== html) {
    console.error("docs/product/roadmap/index.html is out of date. Run: npm run roadmap:build");
    process.exit(1);
  }
  console.log("Roadmap board is up to date with roadmap.json.");
} else {
  writeFileSync(OUT_PATH, html);
  console.log(`Wrote ${path.relative(root, OUT_PATH)} (${data.items.length} items, ${Math.round(html.length / 1024)} KB).`);
}
