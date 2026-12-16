/**
 * Paths for the drag-and-drop Amor.app used with macOS Privacy settings.
 */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const AMOR_APP_NAME = "Amor.app";

export function amorApplicationsAppPath(): string {
  return path.join(homedir(), "Applications", AMOR_APP_NAME);
}

export function amorAppExists(): boolean {
  return existsSync(amorApplicationsAppPath());
}

export function amorAppBinaryPath(): string {
  const macOS = path.join(amorApplicationsAppPath(), "Contents", "MacOS");
  const renamed = path.join(macOS, "Amor");
  if (existsSync(renamed)) return renamed;
  return path.join(macOS, "Electron");
}
