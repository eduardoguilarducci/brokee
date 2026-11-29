import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadVoiceeAgentEnv } from "./load-env.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
loadVoiceeAgentEnv(root);

const rendererURL = process.env.VOICEE_RENDERER_URL || "http://127.0.0.1:5174";
const backendURL = process.env.VOICEE_BACKEND_URL || "http://127.0.0.1:8080";

function waitHTTP(url, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve(true);
      });
      req.on("error", () => {
        if (Date.now() - started > timeoutMs) resolve(false);
        else setTimeout(tick, 200);
      });
    };
    tick();
  });
}

const vite = spawn(
  "npx",
  ["vite", "--host", "127.0.0.1", "--port", "5174", "--strictPort"],
  {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  },
);

const ready = await waitHTTP(rendererURL, 30000);
if (!ready) {
  console.error("Vite did not become ready on", rendererURL);
  vite.kill();
  process.exit(1);
}

const build = spawn("node", ["scripts/build-electron.mjs"], {
  cwd: root,
  stdio: "inherit",
});
await new Promise((resolve, reject) => {
  build.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`build ${code}`))));
});

const electron = spawn("npx", ["electron", "."], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    VOICEE_RENDERER_URL: rendererURL,
    VOICEE_BACKEND_URL: backendURL,
    // Never mutate Voicee sources; spawn Go from the intact tree when needed.
    VOICEE_SPAWN_BACKEND: process.env.VOICEE_SPAWN_BACKEND ?? "1",
    VOICEE_GO_ROOT:
      process.env.VOICEE_GO_ROOT ||
      path.resolve(root, "../voicee/app/voicee"),
  },
});

const stop = () => {
  electron.kill();
  vite.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

electron.on("exit", (code) => {
  vite.kill();
  process.exit(code ?? 0);
});
