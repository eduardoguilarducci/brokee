/** OpenBot bot presentation helpers for the Brokee agent toolbar. */

export const BOT_AVATAR_COLORS = [
  "black",
  "brown",
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "violet",
  "magenta",
  "gray",
] as const;

export type BotAvatarColor = (typeof BOT_AVATAR_COLORS)[number];

export type BotAvatarShape =
  | "blob"
  | "pebble"
  | "squircle"
  | "tablet"
  | "wedge"
  | "hex"
  | "cloud"
  | "teardrop";

export type OpenBotBotSummary = {
  id: string;
  name: string;
  role: string;
  description?: string;
  threadId: string | null;
  avatarShape: BotAvatarShape;
  avatarColor: BotAvatarColor;
  preview?: string;
  updatedAt?: string | null;
};

export type AgentExecStatus =
  | "idle"
  | "running"
  | "completed"
  | "waiting"
  | "failed";

export type BotRuntimeState = {
  botId: string;
  status: AgentExecStatus;
  activeTurnId: string | null;
};

const COLOR_TOKEN: Record<BotAvatarColor, string> = {
  blue: "var(--agent-tint-blue)",
  brown: "var(--agent-tint-brown)",
  red: "var(--agent-tint-red)",
  orange: "var(--agent-tint-orange)",
  yellow: "var(--agent-tint-yellow)",
  green: "var(--agent-tint-green)",
  cyan: "var(--agent-tint-cyan)",
  violet: "var(--agent-tint-violet)",
  magenta: "var(--agent-tint-magenta)",
  gray: "var(--agent-tint-gray)",
  black: "var(--agent-tint-black)",
};

export function isBotAvatarColor(value: unknown): value is BotAvatarColor {
  return typeof value === "string" && (BOT_AVATAR_COLORS as readonly string[]).includes(value);
}

export function tintForBotColor(color: BotAvatarColor | string | undefined): string {
  if (color && isBotAvatarColor(color)) return COLOR_TOKEN[color];
  return COLOR_TOKEN.blue;
}

export function normalizeBotSummary(raw: unknown): OpenBotBotSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id) return null;
  const color = isBotAvatarColor(o.avatarColor) ? o.avatarColor : "blue";
  const shape =
    typeof o.avatarShape === "string" ? (o.avatarShape as BotAvatarShape) : "blob";
  return {
    id: o.id,
    name: typeof o.name === "string" && o.name.trim() ? o.name : "Brokee",
    role: typeof o.role === "string" ? o.role : "",
    description: typeof o.description === "string" ? o.description : undefined,
    threadId: typeof o.threadId === "string" ? o.threadId : null,
    avatarShape: shape,
    avatarColor: color,
    preview: typeof o.preview === "string" ? o.preview : undefined,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : null,
  };
}

export function normalizeBotList(raw: unknown): OpenBotBotSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeBotSummary).filter((b): b is OpenBotBotSummary => !!b);
}

export function splitMainAndSubBots(
  bots: OpenBotBotSummary[],
  mainBotId: string | null,
): { main: OpenBotBotSummary | null; subs: OpenBotBotSummary[] } {
  if (bots.length === 0) return { main: null, subs: [] };
  const main =
    (mainBotId && bots.find((b) => b.id === mainBotId)) || bots[0] || null;
  const subs = main ? bots.filter((b) => b.id !== main.id) : bots;
  return { main, subs };
}

export function statusFromAgentUI(
  agentState: string,
  busy: boolean,
  activeTurnId: string | null,
  botId: string,
  eventBotId: string | null,
): AgentExecStatus {
  const applies = !eventBotId || eventBotId === botId;
  if (!applies) return "idle";
  if (agentState === "error") return "failed";
  if (activeTurnId || busy || agentState === "thinking" || agentState === "tool_calling") {
    return "running";
  }
  if (agentState === "speaking") return "running";
  return "idle";
}
