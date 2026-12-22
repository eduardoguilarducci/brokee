/** Bundles electron/windows.e2e.ts and runs it in Electron. Windows only. */
import { spawnSync } from "node:child_process";
import electron from "electron";
import * as esbuild from "esbuild";

await esbuild.build({
  entryPoints: ["electron/windows.e2e.ts"],
  outfile: "dist-electron/windows.e2e.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron", "uiohook-napi", "koffi"],
  loader: { ".cs": "text" },
});
process.exit(spawnSync(electron, ["dist-electron/windows.e2e.cjs"], { stdio: "inherit" }).status ?? 1);
