/** Rewrite OpenBot / Codex failures into actionable hub copy. */

export function formatOpenBotError(raw: string): string {
  const msg = raw.trim();
  if (!msg) return "OpenBot error.";

  const lower = msg.toLowerCase();
  if (
    lower.includes("401") ||
    lower.includes("unauthorized") ||
    lower.includes("invalidated oauth") ||
    lower.includes("oauth token") ||
    lower.includes("sign-in-required") ||
    lower.includes("not ready or signed in") ||
    /run[`'"]?\s*codex login/i.test(msg) ||
    /codex login/i.test(msg)
  ) {
    return "Codex auth expired (401). In a terminal run `codex login`, then restart Brokee.";
  }

  if (lower.includes("claude") && (lower.includes("auth") || lower.includes("login"))) {
    return "Claude auth required. Run `claude auth login`, then restart Brokee.";
  }

  if (
    lower.includes("active writer") ||
    lower.includes("thread-store conflict") ||
    lower.includes("failed to create session")
  ) {
    return "Codex session was locked (another Codex/ChatGPT process held the thread). Brokee will open a fresh session — try again in a moment.";
  }

  return msg;
}

export function looksLikeAuthFailure(raw: string): boolean {
  return /codex auth expired|401|invalidated oauth|sign-in-required|not ready or signed in/i.test(
    raw,
  );
}
