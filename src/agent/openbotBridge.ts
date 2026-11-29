/** Lightweight shapes for OpenBot agent events forwarded over IPC. */

export type OpenBotAgentEvent = {
  type: string;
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

export function latestAssistantText(snapshot: OpenBotConversationSnapshot): string | null {
  for (let i = snapshot.messages.length - 1; i >= 0; i -= 1) {
    const msg = snapshot.messages[i];
    const role = String(msg.author || msg.role || "").toLowerCase();
    if (role === "assistant" || role === "agent") {
      const text = messageText(msg);
      if (text && msg.status !== "streaming") return text;
      if (text && i === snapshot.messages.length - 1) return text;
    }
  }
  return null;
}
