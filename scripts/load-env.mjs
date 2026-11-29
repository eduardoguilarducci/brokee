import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

/**
 * Load KEY=VALUE from a .env file into process.env.
 * Existing process.env keys win (shell exports override file).
 */
export function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return false;
  const raw = readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1);
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
  return true;
}

export function loadVoiceeAgentEnv(rootDir) {
  const envPath = path.join(rootDir, ".env");
  const loaded = loadEnvFile(envPath);
  if (loaded) console.log(`[env] loaded ${envPath}`);
  return loaded;
}
