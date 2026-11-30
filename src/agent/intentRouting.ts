/**
 * Lightweight home-intent hints for spawning sidebar executors.
 * OpenBot still owns the real plan — this only drives UX (Navigator appears immediately).
 */

export type HubIntent = "navigation" | "telephony" | "general";

/** Tasks that usually need the browser / computer-use path → spawn Brokee Navigator. */
const NAVIGATION_HINT =
  /\b(?:open|navigate|browse|go\s+to|visitar|abrir|navegar|visit)\b/i;

const WEB_SURFACE_HINT =
  /\b(?:https?:\/\/|website|site|página|pagina|url|browser|chrome|web|gmail|outlook|yahoo\s*mail|hotmail|inbox|e-?mails?|unread|caixa\s+de\s+entrada|linkedin|twitter|x\.com|facebook|instagram|notion|figma|docs\.google|drive\.google|calendar|agenda)\b/i;

const WEB_ACTION_HINT =
  /\b(?:search\s+(?:for|the)|pesquis|look\s+up|buscar|checar|verificar|read\s+my|ler\s+meu|check\s+my|how\s+many\s+unread|quantos?\s+(?:e-?mails?|mensagens?))\b/i;

export function classifyHubIntent(raw: string): HubIntent {
  const text = raw.trim();
  if (!text) return "general";
  const lower = text.toLowerCase();

  if (
    /^(?:call|dial|ligar|mute|unmute|hang\s*up|status|desligar|mutar)\b/i.test(lower) ||
    /^\+[1-9]\d{7,14}$/.test(text.replace(/\s+/g, ""))
  ) {
    return "telephony";
  }

  if (NAVIGATION_HINT.test(lower) || WEB_SURFACE_HINT.test(lower) || WEB_ACTION_HINT.test(lower)) {
    return "navigation";
  }

  return "general";
}

/**
 * Optional BrowserHost seed URL so the cyan Navigator has a real tab immediately.
 * Codex computer-use alone often never opens OpenBot's embedded browser.
 */
export function seedBrowserUrlForIntent(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  const explicit = text.match(/https?:\/\/[^\s]+/i);
  if (explicit) return explicit[0].replace(/[),.]+$/g, "");

  const www = text.match(/\bwww\.[^\s]+/i);
  if (www) return `https://${www[0].replace(/[),.]+$/g, "")}`;

  if (/\b(?:outlook)\b/i.test(lower)) return "https://outlook.live.com/mail/";
  if (
    /\b(?:gmail|inbox|e-?mails?|unread|caixa\s+de\s+entrada|mail\.google)\b/i.test(lower)
  ) {
    return "https://mail.google.com/";
  }
  if (/\b(?:google\s+calendar|agenda)\b/i.test(lower)) {
    return "https://calendar.google.com/";
  }
  if (/\blinkedin\b/i.test(lower)) return "https://www.linkedin.com/";
  if (/\b(?:twitter|x\.com)\b/i.test(lower)) return "https://x.com/";

  return null;
}
