/** User-facing transcript: hide internal system noise; keep user + Amor answers. */
export function visibleChatTurns<T extends { role: string }>(turns: T[], limit = 8): T[] {
  return turns.filter((m) => m.role !== "system").slice(-limit);
}

/** All assistant-facing lines speak as Amor — never SYSTEM / NAVIGATOR labels. */
export function chatSpeakerLabel(role: "user" | "agent" | "system"): string {
  switch (role) {
    case "user":
      return "YOU";
    case "agent":
    case "system":
      return "AMOR";
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}
