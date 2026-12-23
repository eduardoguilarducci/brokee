/** Turns what was typed, visited or opened into something safe to keep. */
import type { ValueShape } from "./types";

export function shapeOf(raw: string): ValueShape {
  const s = raw.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return "email";
  if (/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/.test(s)) return "date";
  if (/^\$\s?[\d,]+(\.\d+)?$/.test(s) || /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return "money";
  if (/^\d{5}(-\d{4})?$/.test(s)) return "zip";
  const digits = s.replace(/\D/g, "");
  if (/^[+\d\s().-]+$/.test(s) && digits.length >= 10 && digits.length <= 15) return "phone";
  if (/^[\d.]+$/.test(s)) return "number";
  if (/^[A-HJ-NPR-Z0-9]{17}$/i.test(s) && /\d/.test(s)) return "vin";
  if (/^[\p{L}'’.-]+(\s+[\p{L}'’.-]+){0,3}$/u.test(s) && s.length <= 40) return "name";
  return "text";
}

/** Same value, same comparison key: case, spacing and phone punctuation don't matter. */
export function canonicalValue(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return shapeOf(raw) === "phone" ? s.replace(/\D/g, "").slice(-10) : s;
}

const ID_SEGMENT = /\d|^[0-9a-f-]{16,}$|%40|@|^.{33,}$/i;

/** host/path with record ids replaced. Query and fragment values are dropped. */
export function placeFromUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    // Hash routers keep the page in the fragment.
    const hashPath = /^#!?\//.test(u.hash) ? u.hash.replace(/^#!?/, "").split("?")[0]! : "";
    const segs = (u.pathname + hashPath)
      .split("/")
      .filter(Boolean)
      .map((s) => (ID_SEGMENT.test(s) ? ":id" : s.toLowerCase()));
    return [u.host, ...segs].join("/");
  } catch {
    return undefined;
  }
}

/** Never recorded unless the person takes them off the list. */
export const DEFAULT_PRIVATE_APPS = [
  "1Password",
  "Bitwarden",
  "Dashlane",
  "LastPass",
  "Keychain Access",
  "Passwords",
  "Messages",
  "WhatsApp",
  "Signal",
  "Telegram",
  "FaceTime",
  "Photos",
  "System Settings",
  "Windows Security",
  "KeePass",
  "Phone Link",
];

const PRIVATE_WINDOW = /\b(incognito|private browsing|inprivate)\b/i;
const OWN_APPS = /^(amor|brokee|voicee|loginwindow|screensaverengine|securityagent|coreautha)$/i;

/** Apps (by name) and sites (by host) that must leave no trace at all. */
export function isPrivateContext(
  ctx: { app: string; window?: string | null; place?: string | null },
  privateList: readonly string[],
): boolean {
  const app = ctx.app.trim().toLowerCase();
  if (!app || OWN_APPS.test(app)) return true;
  if (ctx.window && PRIVATE_WINDOW.test(ctx.window)) return true;
  const host = ctx.place?.split("/")[0]?.toLowerCase();
  return privateList.some((raw) => {
    const entry = raw.trim().toLowerCase();
    if (!entry) return false;
    if (app === entry || app.startsWith(`${entry} `)) return true;
    return !!host && entry.includes(".") && (host === entry || host.endsWith(`.${entry}`));
  });
}

const CONSEQUENTIAL =
  /\b(save|submit|send|reply|delete|remove|discard|pay|purchase|buy|checkout|bind|issue|renew|cancel policy|approve|decline|confirm|publish|post|sign(?! ?(?:in|up|out|on)\b)|transfer|book|finali[sz]e|update|apply)\b|^(create|place order|finish|complete|done)\b/i;

/** A control that changes something for real. "Save search" style labels err on the safe side. */
export function isConsequentialLabel(label: string | null | undefined): boolean {
  return !!label && CONSEQUENTIAL.test(label.replace(/[_-]/g, " "));
}
