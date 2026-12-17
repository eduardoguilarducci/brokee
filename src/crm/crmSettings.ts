/**
 * The broker's CRM address (Settings → CRM). Shared by Electron main and the UI.
 *
 * Any web CRM works: Amor finds the search box and the records by page structure.
 * The default is a demo agency CRM with US test customers, used for Goal 1 until
 * a broker sets their own address. AMOR_CRM_URL overrides it for a whole install.
 */
export const DEFAULT_CRM_URL = "https://baydesk-quote-compass.lovable.app/";

export type CrmConnection = "not_set_up" | "checking" | "connected" | "signed_out" | "unreachable";

export type CrmSettingsView = {
  url: string;
  defaultUrl: string;
  connection: CrmConnection;
  /** Amor has a recorded lookup for this CRM (replays without trial and error). */
  recorded: boolean;
  currentUrl: string | null;
};

/** Accept "crm.example.com", "https://crm.example.com/app" … ; reject anything else. */
export function normalizeCrmUrl(raw: string): string | null {
  let s = String(raw || "").trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname || !/[.]|^localhost$/i.test(u.hostname)) return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export function crmConnectionLabel(c: CrmConnection): string {
  switch (c) {
    case "connected":
      return "Connected";
    case "checking":
      return "Checking…";
    case "signed_out":
      return "Signed out";
    case "unreachable":
      return "Can't reach it";
    case "not_set_up":
    default:
      return "Not set up";
  }
}
