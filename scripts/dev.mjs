import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadVoiceeAgentEnv } from "./load-env.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
loadVoiceeAgentEnv(root);

const rendererURL = process.env.VOICEE_RENDERER_URL || "http://127.0.0.1:5174";
const backendURL = process.env.VOICEE_BACKEND_URL || "http://127.0.0.1:8080";
const applicationsApp = path.join(homedir(), "Applications", "Amor.app");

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

function stockElectronLaunch() {
  return { cmd: "npx", args: ["electron", "."], label: "stock Electron" };
}

async function resolveLaunch() {
  if (process.env.VOICEE_USE_STOCK_ELECTRON === "1" || process.platform !== "darwin") {
    return stockElectronLaunch();
  }

  const prepareCode = await new Promise((resolve) => {
    const prepare = spawn("node", ["scripts/prepare-macos-dev-app.mjs"], {
      cwd: root,
      stdio: "inherit",
    });
    prepare.on("exit", (code) => resolve(code ?? 1));
  });
  if (prepareCode !== 0) {
    console.warn("prepare-macos-dev-app failed — launching stock Electron.");
    return stockElectronLaunch();
  }

  try {
    const meta = JSON.parse(
      readFileSync(path.join(root, "dist-electron", "amor-dev-app.json"), "utf8"),
    );
    const appPath = meta.appPath || applicationsApp;
    const binary = meta.binary || path.join(appPath, "Contents/MacOS/Electron");
    const icu = path.join(
      appPath,
      "Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/icudtl.dat",
    );
    if (existsSync(binary) && existsSync(icu)) {
      console.log("Launching", appPath);
      return {
        cmd: binary,
        args: ["."],
        appPath,
        label: "Amor.app (~/Applications)",
        launchServices: process.platform === "darwin",
      };
    }
  } catch (err) {
    console.warn("Amor.app metadata unreadable:", err);
  }
  console.warn("Amor.app incomplete — launching stock Electron.");
  return stockElectronLaunch();
}

const vite = spawn(
  "npx",
  ["vite", "--host", "127.0.0.1", "--port", "5174", "--strictPort"],
  {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    // npx is a .cmd file on Windows, which only a shell can start.
    shell: process.platform === "win32",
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

const electronEnv = {
  ...process.env,
  VOICEE_DEV: "1",
  NODE_ENV: process.env.NODE_ENV || "development",
  VOICEE_RENDERER_URL: rendererURL,
  VOICEE_BACKEND_URL: backendURL,
  VOICEE_SPAWN_BACKEND: process.env.VOICEE_SPAWN_BACKEND ?? "1",
  VOICEE_GO_ROOT:
    process.env.VOICEE_GO_ROOT ||
    path.resolve(root, "../voicee/app/voicee"),
};

const launch = await resolveLaunch();
console.log("Electron launch:", launch.label);

function launcherBinary() {
  const src = path.join(root, "scripts", "launch-macos-app.swift");
  const bin = path.join(root, "dist-electron", "launch-macos-app");
  const stale = !existsSync(bin) || statSync(src).mtimeMs > statSync(bin).mtimeMs;
  if (!stale) return bin;
  const compiled = spawnSync("swiftc", ["-O", "-o", bin, src], { stdio: "inherit" });
  if (compiled.status !== 0) {
    throw new Error("swiftc failed to build launch-macos-app");
  }
  return bin;
}

function envForLaunch() {
  const out = {};
  for (const [key, value] of Object.entries(electronEnv)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

/** Quit a Launch Services instance. Direct spawn is tracked via the child handle. */
function quitAmorApp() {
  spawnSync("osascript", ["-e", 'tell application id "com.amor.companion" to quit'], {
    stdio: "ignore",
  });
}

if (launch.launchServices && launch.appPath) {
  quitAmorApp();
  const bin = launcherBinary();
  const child = spawn(bin, [launch.appPath, root], { stdio: ["pipe", "inherit", "inherit"] });
  child.stdin.end(JSON.stringify(envForLaunch()));
  const code = await new Promise((resolve) => child.on("exit", (status) => resolve(status ?? 1)));
  if (code !== 0) {
    console.error("Launch Services start failed — falling back to the app binary.");
    const electron = spawn(launch.cmd, [root], {
      cwd: root,
      stdio: "inherit",
      env: electronEnv,
    });
    const stop = () => {
      electron.kill();
      vite.kill();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    electron.on("exit", (status) => {
      vite.kill();
      process.exit(status ?? 0);
    });
  } else {
    console.log("Amor is running through Launch Services. Ctrl+C stops Vite and quits Amor.");
    const stop = () => {
      quitAmorApp();
      vite.kill();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    await new Promise(() => {});
  }
} else {
  const electron = spawn(launch.cmd, launch.args, {
    shell: process.platform === "win32",
    cwd: root,
    stdio: "inherit",
    env: electronEnv,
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
}
