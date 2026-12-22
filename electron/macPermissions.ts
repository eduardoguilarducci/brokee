/**
 * macOS Screen Recording + Accessibility probes for computer-use and desktop lessons.
 * Screen Recording is added from System Settings’ + button (file chooser).
 * Electron file drags are ignored by that list.
 */

import { app, desktopCapturer, nativeImage, shell, systemPreferences } from "electron";
import type { WebContents } from "electron";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import koffi from "koffi";
import path from "node:path";
import {
  computerUseReady,
  type ComputerUsePrerequisites,
} from "./computerUseReady";
import { amorApplicationsAppPath } from "./amorAppPath";

export type MacPermissionId = "screen-recording" | "accessibility";

export type MacPermissionState =
  | "granted"
  | "denied"
  | "not-determined"
  | "restricted"
  | "unknown";

export type MacPermissionsState = {
  screenRecording: MacPermissionState;
  accessibility: MacPermissionState;
};

export type MacPermissionsSnapshot = MacPermissionsState & {
  prerequisites: ComputerUsePrerequisites;
  tccAppName: string;
  execPath: string;
  hint: string;
  amorAppPath: string;
  /** True when a live capture probe got non-empty screen thumbnails. */
  screenCaptureProbeOk: boolean;
};

export type { ComputerUsePrerequisites };
export { computerUseReady };

let screenClientRegistered = false;

/**
 * System Settings ignores file drags that do not come from Finder.
 * CGRequestScreenCaptureAccess registers this process in the Screen Recording list.
 */
export function registerScreenCaptureClient(): void {
  if (process.platform !== "darwin" || screenClientRegistered) return;
  screenClientRegistered = true;
  try {
    const coreGraphics = koffi.load(
      "/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics",
    );
    const request = coreGraphics.func("bool CGRequestScreenCaptureAccess()") as () => boolean;
    const granted = request();
    console.log(
      "[permissions] CGRequestScreenCaptureAccess →",
      granted,
      "media",
      systemPreferences.getMediaAccessStatus("screen"),
    );
  } catch (err) {
    screenClientRegistered = false;
    console.warn("[permissions] could not register screen capture client", err);
  }
}

const SCREEN_SETTINGS_URLS = [
  "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
  "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_ScreenCapture",
];

const ACCESSIBILITY_SETTINGS_URLS = [
  "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Accessibility",
];

export function tccAppName(): string {
  try {
    return app.getName() || "Amor";
  } catch {
    return "Amor";
  }
}

function buildHint(state: MacPermissionsState, probeOk: boolean): string {
  const appPath = amorApplicationsAppPath();
  const parts = [
    `In System Settings, click + under Screen & System Audio Recording and choose Amor.app (do not use a leftover “Electron.app” row — that is a different binary).`,
    `Target app: ${appPath}. After the switch is on, quit Amor fully and reopen, then Recheck.`,
  ];
  if (state.screenRecording !== "granted" && !probeOk) {
    parts.unshift("Screen Recording still looks off for this Amor process.");
  }
  if (state.accessibility !== "granted") {
    parts.push("Accessibility is still off for this process.");
  }
  return parts.join(" ");
}

/** Live probe: empty thumbnails usually mean Screen Recording is off. */
export async function probeScreenCaptureWorks(): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  try {
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: 32, height: 32 },
      fetchWindowIcons: false,
    });
    return sources.some((s) => s.thumbnail && !s.thumbnail.isEmpty());
  } catch {
    return false;
  }
}

export function readComputerUsePrerequisites(
  probeOk = false,
): ComputerUsePrerequisites {
  if (process.platform !== "darwin") {
    return { screenRecording: false, accessibility: false };
  }
  const status = systemPreferences.getMediaAccessStatus("screen");
  return {
    screenRecording: status === "granted" || probeOk,
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),
  };
}

/**
 * What reading and driving other apps needs. Windows asks for no permission.
 * Kept apart from readComputerUsePrerequisites, which also answers for the
 * agent runtime's own Mac-only computer use.
 */
export function readDesktopPrerequisites(probeOk = false): ComputerUsePrerequisites {
  if (process.platform === "win32") return { screenRecording: true, accessibility: true };
  return readComputerUsePrerequisites(probeOk);
}

export function readMacPermissions(): MacPermissionsState {
  if (process.platform === "win32") return { screenRecording: "granted", accessibility: "granted" };
  if (process.platform !== "darwin") {
    return { screenRecording: "unknown", accessibility: "unknown" };
  }
  return {
    screenRecording: systemPreferences.getMediaAccessStatus("screen") as MacPermissionState,
    accessibility: systemPreferences.isTrustedAccessibilityClient(false)
      ? "granted"
      : "not-determined",
  };
}

export async function permissionsSnapshot(): Promise<MacPermissionsSnapshot> {
  if (process.platform === "darwin") registerScreenCaptureClient();
  const state = readMacPermissions();
  const probeOk =
    state.screenRecording === "granted" ? true : await probeScreenCaptureWorks();
  const prerequisites = readDesktopPrerequisites(probeOk);
  // Reflect probe in reported screen state for the UI.
  const screenRecording: MacPermissionState =
    prerequisites.screenRecording && state.screenRecording !== "granted"
      ? "granted"
      : state.screenRecording;
  const merged: MacPermissionsState = {
    screenRecording,
    accessibility: state.accessibility,
  };
  return {
    ...merged,
    prerequisites,
    tccAppName: tccAppName(),
    execPath: process.execPath,
    hint: buildHint(merged, probeOk),
    amorAppPath: amorApplicationsAppPath(),
    screenCaptureProbeOk: probeOk,
  };
}

async function openPrivacyPane(urls: string[]): Promise<void> {
  for (const url of urls) {
    try {
      await shell.openExternal(url);
      return;
    } catch {
      // Try next deep link.
    }
  }
}

/** Prepare script must run with Node, not Electron. Never --force here (keeps TCC). */
export function prepareAmorAppForDragDrop(projectRoot: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const script = path.join(projectRoot, "scripts", "prepare-macos-dev-app.mjs");
    if (!existsSync(script)) {
      reject(new Error(`Missing ${script}`));
      return;
    }
    const child = spawn("node", [script], {
      cwd: projectRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      const appPath = amorApplicationsAppPath();
      if (code === 0 && existsSync(appPath)) {
        resolve(appPath);
        return;
      }
      reject(
        new Error(
          stderr.trim() ||
            `Failed to prepare Amor.app for permissions (exit ${code ?? "?"}).`,
        ),
      );
    });
  });
}

function dragIconForApp(appPath: string) {
  const icns = path.join(appPath, "Contents", "Resources", "electron.icns");
  if (existsSync(icns)) {
    try {
      const img = nativeImage.createFromPath(icns);
      if (!img.isEmpty()) return img.resize({ width: 64, height: 64 });
    } catch (err) {
      console.warn("[permissions] icns icon unreadable", err);
    }
  }
  // Empty icons make startDrag a no-op on macOS — fall back to a tiny bitmap.
  return nativeImage.createFromDataURL(
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAhElEQVR4nO3YMQ0AIAwEwQzhfyYdFOBgZ2bWJNn7nJkBAAAAAAAAAAD4dwPa2t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3gMAAAAAwL8b0Nb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29vb29h4DAAAAAPh3AwAAAAAAAAAAAAAAAADfgQEAAAD//wMA4m0B0qkAAAAASUVORK5CYII=",
  );
}

/**
 * Native drag-out of Amor.app. Must stay synchronous — Electron only accepts
 * startDrag during the renderer dragstart turn (awaiting prepare breaks the gesture).
 */
export function startAmorAppDrag(webContents: WebContents): boolean {
  if (process.platform !== "darwin") return false;
  const appPath = amorApplicationsAppPath();
  if (!existsSync(appPath)) return false;
  try {
    // Pass a NativeImage. A raw .icns path throws and kills the main process.
    webContents.startDrag({
      file: appPath,
      icon: dragIconForApp(appPath),
    });
    return true;
  } catch (err) {
    console.error("[permissions] startDrag failed", err);
    return false;
  }
}

/** Warm ~/Applications/Amor.app so the next drag gesture is sync-ready. */
export function ensureAmorAppReady(projectRoot: string): Promise<string> {
  if (process.platform !== "darwin") return Promise.resolve(process.execPath);
  return prepareAmorAppForDragDrop(projectRoot);
}

/** Open the privacy pane (+ optional Accessibility prompt). Does not open Finder. */
export async function openMacPermissionSettings(
  projectRoot: string,
  permission: MacPermissionId = "screen-recording",
): Promise<MacPermissionsSnapshot> {
  if (process.platform !== "darwin") return permissionsSnapshot();

  await prepareAmorAppForDragDrop(projectRoot);

  if (permission === "screen-recording") {
    registerScreenCaptureClient();
  }

  if (permission === "accessibility") {
    systemPreferences.isTrustedAccessibilityClient(true);
    await openPrivacyPane(ACCESSIBILITY_SETTINGS_URLS);
  } else {
    try {
      await probeScreenCaptureWorks();
    } catch (err) {
      console.warn("Screen capture probe failed:", err);
    }
    await openPrivacyPane(SCREEN_SETTINGS_URLS);
  }

  return permissionsSnapshot();
}

/** Optional: reveal in Finder for power users. */
export async function revealAmorAppInFinder(
  projectRoot: string,
): Promise<MacPermissionsSnapshot> {
  if (process.platform !== "darwin") return permissionsSnapshot();
  const appPath = await prepareAmorAppForDragDrop(projectRoot);
  shell.showItemInFolder(appPath);
  return permissionsSnapshot();
}

/** @deprecated Prefer openMacPermissionSettings — kept for IPC compatibility. */
export async function revealAmorAppForPermissions(
  projectRoot: string,
  permission: MacPermissionId = "screen-recording",
): Promise<MacPermissionsSnapshot> {
  return openMacPermissionSettings(projectRoot, permission);
}

export async function requestMacPermission(
  permission: MacPermissionId,
  projectRoot: string,
): Promise<MacPermissionsSnapshot> {
  return openMacPermissionSettings(projectRoot, permission);
}
