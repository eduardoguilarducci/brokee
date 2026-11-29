/**
 * Deterministic telephony intents handled by Voicee REST — never require OpenBot/Codex.
 * Ambiguous / multi-step NL stays on the OpenBot agent path.
 */

export type VoiceeShortcut =
  | { kind: "dial"; to: string; source: "e164" | "contact" }
  | { kind: "mute" }
  | { kind: "unmute" }
  | { kind: "hangup" }
  | { kind: "status" };

const E164 = /^\+[1-9]\d{7,14}$/;

/** Normalize a typed/spoken phone fragment to E.164 when possible. */
export function normalizeE164(raw: string): string | null {
  let n = raw.replace(/[^\d+]/g, "");
  if (!n) return null;
  if (!n.startsWith("+")) {
    if (n.startsWith("00") && n.length > 2) n = `+${n.slice(2)}`;
    else if (n.startsWith("55") && n.length >= 12 && n.length <= 13) n = `+${n}`;
    else if (n.startsWith("0") && (n.length === 11 || n.length === 12)) n = `+55${n.slice(1)}`;
    else if (n.length === 10 || n.length === 11) n = `+55${n}`;
    else n = `+${n}`;
  }
  return E164.test(n) ? n : null;
}

/**
 * Parse a composer/mic utterance into a Voicee shortcut, or null to defer to OpenBot.
 */
export function parseVoiceeShortcut(raw: string): VoiceeShortcut | null {
  const text = raw.trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // Bare E.164
  const bare = normalizeE164(text);
  if (bare && /^\+[\d\s()-]+$/.test(text.replace(/\s+/g, ""))) {
    return { kind: "dial", to: bare, source: "e164" };
  }

  // call / dial / ligar … (keep original casing for contact names)
  const callMatch = text.match(/^(?:call|dial|ligar(?:\s+para)?|phone)\s+(.+)$/i);
  if (callMatch) {
    const target = callMatch[1].trim();
    const e164 = normalizeE164(target);
    if (e164) return { kind: "dial", to: e164, source: "e164" };
    // Named contact — still Voicee REST via search, not OpenBot
    if (/^[\p{L}\p{N} .'-]+$/u.test(target) && target.length >= 2) {
      return { kind: "dial", to: target, source: "contact" };
    }
  }

  if (/^(?:mute|mutar|silenciar)(?:\s+(?:the\s+)?call)?$/i.test(lower) || lower === "mudo") {
    return { kind: "mute" };
  }

  if (
    /^(?:unmute|desmutar|desligar\s+mudo|ativar\s+som)(?:\s+(?:the\s+)?call)?$/i.test(
      lower,
    )
  ) {
    return { kind: "unmute" };
  }

  if (
    /^(?:hang\s*up|end(?:\s+the)?\s+call|hangup|desligar|encerrar(?:\s+a)?\s+chamada|end call)$/i.test(
      lower,
    )
  ) {
    return { kind: "hangup" };
  }

  if (
    /^(?:status|active(?:\s+call)?(?:\s+status)?|call status|estado(?:\s+da\s+chamada)?)$/i.test(
      lower,
    )
  ) {
    return { kind: "status" };
  }

  return null;
}
