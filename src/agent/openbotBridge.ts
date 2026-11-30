/** Lightweight shapes for OpenBot agent events forwarded over IPC. */

export type {
  OpenBotBotSummary,
  BotAvatarColor,
  BotAvatarShape,
} from "../state/openBotBots";
export { normalizeBotList, normalizeBotSummary } from "../state/openBotBots";

export type OpenBotAgentEvent = {
  type: string;
  botId?: string;
  [key: string]: unknown;
};

export type OpenBotConversationMessage = {
  id: string;
  author?: string;
  role?: string;
  text?: string;
  status?: string;
};

export type OpenBotConversationSnapshot = {
  botId: string;
  threadId: string | null;
  activeTurnId: string | null;
  messages: OpenBotConversationMessage[];
};

export type OpenBotBrowserTab = {
  id: string;
  title: string;
  url: string;
  loading: boolean;
};

export function messageText(msg: OpenBotConversationMessage): string {
  return typeof msg.text === "string" ? msg.text.trim() : "";
}

export function latestAssistantMessage(
  snapshot: OpenBotConversationSnapshot,
): OpenBotConversationMessage | null {
  for (let i = snapshot.messages.length - 1; i >= 0; i -= 1) {
    const msg = snapshot.messages[i];
    const role = String(msg.author || msg.role || "").toLowerCase();
    if (role === "assistant" || role === "agent") {
      if (messageText(msg)) return msg;
    }
  }
  return null;
}

export function latestAssistantText(snapshot: OpenBotConversationSnapshot): string | null {
  const msg = latestAssistantMessage(snapshot);
  if (!msg) return null;
  const text = messageText(msg);
  if (!text) return null;
  if (msg.status !== "streaming") return text;
  // Prefer a completed assistant message over a trailing streaming stub.
  for (let i = snapshot.messages.length - 1; i >= 0; i -= 1) {
    const candidate = snapshot.messages[i];
    const role = String(candidate.author || candidate.role || "").toLowerCase();
    if (role !== "assistant" && role !== "agent") continue;
    const candidateText = messageText(candidate);
    if (candidateText && candidate.status !== "streaming") return candidateText;
  }
  return text;
}

export function isAssistantStreaming(snapshot: OpenBotConversationSnapshot): boolean {
  const msg = latestAssistantMessage(snapshot);
  return !!msg && msg.status === "streaming";
}
