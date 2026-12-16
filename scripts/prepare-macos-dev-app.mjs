/**
 * Build ~/Applications/Amor.app for drag-and-drop into System Settings.
 *
 * Important: do NOT recreate the app on every launch — wiping it orphans TCC
 * grants (macOS keeps showing an old “Electron” entry while the new binary
 * still looks ungranted).
 *
 * Renames Contents/MacOS/Electron → Amor so Privacy lists “Amor”.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
const electronVersion = require("electron/package.json").version;

const APP_NAME = "Amor";
const EXEC_NAME = "Amor";
// Unique id so System Settings lists Amor, not the stock Electron.app that
// shares com.github.Electron.
const BUNDLE_ID = "com.amor.companion";
const STOCK_BUNDLE_PREFIX = "com.github.Electron";
const outApp = path.join(root, "dist-electron", `${APP_NAME}.app`);
const applicationsApp = path.join(homedir(), "Applications", `${APP_NAME}.app`);

function electronAppPath() {
  const binary = require("electron");
  return path.resolve(binary, "../../..");
}

function plistBuddy(plist, command) {
  const res = spawnSync("/usr/libexec/PlistBuddy", ["-c", command, plist], {
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`PlistBuddy failed (${command}): ${res.stderr || res.stdout}`);
  }
}

function ensurePlistString(plist, key, value) {
  const quoted = JSON.stringify(String(value));
  const exists = spawnSync(
    "/usr/libexec/PlistBuddy",
    ["-c", `Print :${key}`, plist],
    { encoding: "utf8" },
  );
  if (exists.status === 0) {
    plistBuddy(plist, `Set :${key} ${quoted}`);
  } else {
    plistBuddy(plist, `Add :${key} string ${quoted}`);
  }
}

function icuPath(appRoot) {
  return path.join(
    appRoot,
    "Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/icudtl.dat",
  );
}

function stampPath(appRoot) {
  return path.join(appRoot, "Contents", "Resources", ".amor-electron-version");
}

function binaryPath(appRoot) {
  const renamed = path.join(appRoot, "Contents", "MacOS", EXEC_NAME);
  if (existsSync(renamed)) return renamed;
  return path.join(appRoot, "Contents", "MacOS", "Electron");
}

function appIsReusable(destApp) {
  if (!existsSync(destApp) || !existsSync(icuPath(destApp))) return false;
  if (!existsSync(binaryPath(destApp))) return false;
  try {
    const stamped = readFileSync(stampPath(destApp), "utf8").trim();
    return stamped === electronVersion;
  } catch {
    return false;
  }
}

function writeLocalizedNames(destApp) {
  const enDir = path.join(destApp, "Contents", "Resources", "en.lproj");
  mkdirSync(enDir, { recursive: true });
  // Binary plist-strings so Privacy UI prefers “Amor” over stock Electron locals.
  const stringsPath = path.join(enDir, "InfoPlist.strings");
  const body = `CFBundleName = "${APP_NAME}";\nCFBundleDisplayName = "${APP_NAME}";\n`;
  writeFileSync(stringsPath, body, "utf8");
  spawnSync("plutil", ["-convert", "binary1", stringsPath], { encoding: "utf8" });
}

function plistBundleId(plist) {
  const res = spawnSync("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleIdentifier", plist], {
    encoding: "utf8",
  });
  return res.status === 0 ? res.stdout.trim() : "";
}

function retargetBundleIdentity(destApp) {
  const mainPlist = path.join(destApp, "Contents", "Info.plist");
  if (plistBundleId(mainPlist) === BUNDLE_ID) return false;

  const plists = [
    mainPlist,
    path.join(destApp, "Contents/Frameworks/Electron Helper.app/Contents/Info.plist"),
    path.join(destApp, "Contents/Frameworks/Electron Helper (GPU).app/Contents/Info.plist"),
    path.join(destApp, "Contents/Frameworks/Electron Helper (Renderer).app/Contents/Info.plist"),
    path.join(destApp, "Contents/Frameworks/Electron Helper (Plugin).app/Contents/Info.plist"),
  ];
  for (const plist of plists) {
    if (!existsSync(plist)) continue;
    const current = plistBundleId(plist);
    if (!current.startsWith(STOCK_BUNDLE_PREFIX) && current !== BUNDLE_ID && !current.startsWith(`${BUNDLE_ID}.`)) {
      continue;
    }
    const next = current.replace(STOCK_BUNDLE_PREFIX, BUNDLE_ID);
    ensurePlistString(plist, "CFBundleIdentifier", next);
  }
  ensurePlistString(mainPlist, "CFBundleIdentifier", BUNDLE_ID);
  return true;
}

function adHocSign(destApp) {
  spawnSync("xattr", ["-cr", destApp], { encoding: "utf8" });
  const sign = spawnSync(
    "codesign",
    ["--force", "--sign", "-", "--timestamp=none", destApp],
    { encoding: "utf8" },
  );
  if (sign.status !== 0) {
    console.warn("Ad-hoc codesign skipped/failed:", (sign.stderr || sign.stdout || "").trim());
  }
}

function refreshAppIdentity(destApp) {
  const plist = path.join(destApp, "Contents", "Info.plist");
  if (plistBundleId(plist) === BUNDLE_ID) return;

  const macOS = path.join(destApp, "Contents", "MacOS");
  const from = path.join(macOS, "Electron");
  const to = path.join(macOS, EXEC_NAME);
  if (existsSync(from) && !existsSync(to)) {
    renameSync(from, to);
  }
  ensurePlistString(plist, "CFBundleExecutable", EXEC_NAME);
  ensurePlistString(plist, "CFBundleName", APP_NAME);
  ensurePlistString(plist, "CFBundleDisplayName", APP_NAME);
  ensurePlistString(
    plist,
    "NSScreenCaptureUsageDescription",
    "Amor records your screen to teach and replay desktop lessons.",
  );
  ensurePlistString(
    plist,
    "NSAppleEventsUsageDescription",
    "Amor needs Accessibility to watch and control the desktop for lessons.",
  );
  writeLocalizedNames(destApp);
  const changed = retargetBundleIdentity(destApp);
  if (changed) {
    console.log(`prepare-macos-dev-app: bundle id → ${BUNDLE_ID} (re-sign once)`);
    adHocSign(destApp);
  }
}

function materializeApp(destApp, { force = false } = {}) {
  if (!force && appIsReusable(destApp)) {
    console.log(`prepare-macos-dev-app: reuse ${destApp} (electron ${electronVersion})`);
    refreshAppIdentity(destApp);
    return binaryPath(destApp);
  }

  const srcApp = electronAppPath();
  if (!existsSync(srcApp)) {
    throw new Error(`Electron.app not found at ${srcApp}`);
  }
  if (!existsSync(icuPath(srcApp))) {
    throw new Error("Source Electron.app is missing icudtl.dat — reinstall electron.");
  }

  mkdirSync(path.dirname(destApp), { recursive: true });
  rmSync(destApp, { recursive: true, force: true });

  const copy = spawnSync("ditto", [srcApp, destApp], { encoding: "utf8" });
  if (copy.status !== 0) {
    throw new Error(`ditto failed: ${copy.stderr || copy.stdout}`);
  }

  refreshAppIdentity(destApp);

  if (!existsSync(icuPath(destApp))) {
    rmSync(destApp, { recursive: true, force: true });
    throw new Error(`${destApp} is missing icudtl.dat after prepare`);
  }

  const binary = binaryPath(destApp);
  if (!existsSync(binary)) {
    throw new Error(`Binary missing: ${binary}`);
  }

  writeFileSync(stampPath(destApp), `${electronVersion}\n`);
  return binary;
}

if (process.platform !== "darwin") {
  console.log("prepare-macos-dev-app: skip (not macOS)");
  process.exit(0);
}

const force = process.argv.includes("--force");

try {
  // Prefer a stable ~/Applications install for TCC + drag-and-drop.
  const applicationsBinary = materializeApp(applicationsApp, { force });
  // Keep a project copy in sync for tooling; reuse when possible.
  const binary = materializeApp(outApp, { force });

  const meta = {
    appName: APP_NAME,
    bundleId: BUNDLE_ID,
    electronVersion,
    appPath: applicationsApp,
    projectAppPath: outApp,
    binary: applicationsBinary,
    projectBinary: binary,
    preparedAt: new Date().toISOString(),
    privacyListName: "Amor.app",
    dragDropHint:
      "Drag Amor from the Lessons panel into Screen Recording + Accessibility. Ignore leftover Electron.app rows — they are a different binary. Quit and reopen Amor after enabling — do not recreate the .app.",
  };

  writeFileSync(
    path.join(root, "dist-electron", "amor-dev-app.json"),
    JSON.stringify(meta, null, 2) + "\n",
  );

  const lsregister =
    "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
  const registered = spawnSync(lsregister, ["-f", "-R", "-trusted", applicationsApp], {
    encoding: "utf8",
  });
  if (registered.status !== 0) {
    console.warn("lsregister failed:", (registered.stderr || registered.stdout || "").trim());
  }

  console.log(`prepare-macos-dev-app: ${applicationsApp}`);
  console.log(`  electron: ${electronVersion}`);
  console.log(`  executable: ${applicationsBinary}`);
  console.log(`  drag into System Settings: ${applicationsApp}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
