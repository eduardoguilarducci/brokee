/**
 * Home-intent hints for UX only.
 * Generic questions stay on Brokee. Navigator is reserved for explicit browser work.
 */

export type HubIntent = "navigation" | "telephony" | "general";

const BROWSE_VERB =
  /\b(?:open|navigate|browse|go\s+to|visit|visitar|abrir|abra|navegar|navegue|acesse|acessar|vá\s+(?:para|pro|pra)|vai\s+(?:para|pro|pra))\b/i;

const URL_HINT = /https?:\/\/|\bwww\./i;

/**
 * Bare hostnames the user expects the browser to open
 * ("navigate to globo.com", "navegue em cursor.com").
 * Excludes email-like tokens (user@host).
 */
const BARE_DOMAIN =
  /(?<!@)\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com\.br|co\.uk|com|org|net|io|ai|dev|app|co|uk|br|info|me|tv|gg|xyz|local)(?:\/[^\s]*)?\b/i;

/** Concrete web destinations — not generic words like "web" / "search". */
const WEB_TARGET =
  /\b(?:website|site|página|pagina|url|browser|chrome|gmail|outlook|yahoo\s*mail|hotmail|inbox|e-?mails?|caixa\s+de\s+entrada|linkedin|twitter|x\.com|facebook|instagram|notion|figma|docs\.google|drive\.google|calendar|agenda|mail\.google)\b/i;

const MAILBOX_ACTION =
  /\b(?:check\s+my|read\s+my|ler\s+meu|verificar\s+minha|checar\s+minha|how\s+many\s+unread|quantos?\s+(?:e-?mails?|mensagens?)|unread|última\s+mensagem|last\s+e-?mail)\b/i;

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

  // Explicit URL → browser path.
  if (URL_HINT.test(text)) return "navigation";

  // Browse verb + bare domain ("navigate to globo.com", "navegue em cursor.com").
  if (BROWSE_VERB.test(lower) && BARE_DOMAIN.test(text)) return "navigation";

  // Browse verb aimed at a real web surface ("open gmail", "navigate to LinkedIn").
  if (BROWSE_VERB.test(lower) && WEB_TARGET.test(lower)) return "navigation";

  // Mailbox actions that clearly need the live inbox in a browser.
  if (MAILBOX_ACTION.test(lower) && WEB_TARGET.test(lower)) return "navigation";
  if (/\b(?:how\s+many\s+unread|quantos?\s+e-?mails?)\b/i.test(lower)) return "navigation";

  // Everything else — including generic Q&A / "search for X" knowledge — stays on Brokee.
  return "general";
}

/**
 * Optional BrowserHost seed URL so the cyan Navigator has a real tab immediately.
 * Codex computer-use alone often never opens OpenBot's embedded browser.
 */
export function seedBrowserUrlForIntent(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (classifyHubIntent(text) !== "navigation") return null;
  const lower = text.toLowerCase();

  const explicit = text.match(/https?:\/\/[^\s]+/i);
  if (explicit) return explicit[0].replace(/[),.]+$/g, "");

  const www = text.match(/\bwww\.[^\s]+/i);
  if (www) return `https://${www[0].replace(/[),.]+$/g, "")}`;

  const bare = text.match(BARE_DOMAIN);
  if (bare) {
    const host = bare[0].replace(/[),.]+$/g, "");
    if (!/^https?:\/\//i.test(host)) return `https://${host}`;
    return host;
  }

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
