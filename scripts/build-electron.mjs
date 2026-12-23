import * as esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const openbot = path.resolve(root, "../openbot-apache");

await esbuild.build({
  entryPoints: [path.join(root, "electron/main.ts"), path.join(root, "electron/preload.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  outdir: path.join(root, "dist-electron"),
  // .cjs so Electron loads CommonJS even when package.json has "type": "module"
  outExtension: { ".js": ".cjs" },
  external: ["electron", "@anthropic-ai/claude-agent-sdk", "uiohook-napi", "koffi"],
  sourcemap: true,
  // The Windows helper travels inside the bundle as text.
  loader: { ".cs": "text" },
  packages: "bundle",
  // Resolve deps installed in voicee-agent even when sources live in openbot-apache.
  nodePaths: [path.join(root, "node_modules"), path.join(openbot, "node_modules")],
  alias: {
    "openbot-apache/runtime": path.join(openbot, "src/runtime/index.ts"),
  },
  logLevel: "info",
});

console.log("electron build ok → dist-electron/*.cjs");
