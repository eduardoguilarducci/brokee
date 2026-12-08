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

/** Hub Electric Blue — reserved for Brokee home. */
export const HUB_AVATAR_COLOR: BotAvatarColor = "blue";

/** Navigator teal — reserved for Brokee Navigator. */
export const NAVIGATOR_RESERVED_COLOR: BotAvatarColor = "cyan";

const RESERVED_AGENT_COLORS: ReadonlySet<BotAvatarColor> = new Set([
  HUB_AVATAR_COLOR,
  NAVIGATOR_RESERVED_COLOR,
]);

/**
 * Playful specialist palette only — vivid, smooth tints.
 * Dark / heavy hues (red, brown, black, gray) are kept in BOT_AVATAR_COLORS
 * for legacy data but are never assigned to new/rematched specialists.
 */
export const SPECIALIST_AVATAR_COLORS: readonly BotAvatarColor[] = [
  "orange",
  "yellow",
  "green",
  "violet",
  "magenta",
];

const HEAVY_AGENT_COLORS: ReadonlySet<BotAvatarColor> = new Set([
  "red",
  "brown",
  "black",
  "gray",
]);

export function isFriendlySpecialistColor(color: BotAvatarColor | string | undefined): boolean {
  return (
    !!color &&
    isBotAvatarColor(color) &&
    (SPECIALIST_AVATAR_COLORS as readonly string[]).includes(color)
  );
}

export function isHeavyAgentColor(color: BotAvatarColor | string | undefined): boolean {
  return !!color && isBotAvatarColor(color) && HEAVY_AGENT_COLORS.has(color);
}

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

export function isReservedAgentColor(color: BotAvatarColor | string | undefined): boolean {
  return !!color && isBotAvatarColor(color) && RESERVED_AGENT_COLORS.has(color);
}

/**
 * Next unused friendly specialist color.
 * Never returns hub blue, navigator cyan, heavy darks, or a color already in `used`.
 */
export function pickNextAgentColor(used: readonly BotAvatarColor[]): BotAvatarColor {
  const taken = new Set<BotAvatarColor>([
    HUB_AVATAR_COLOR,
    NAVIGATOR_RESERVED_COLOR,
    ...used.filter(isBotAvatarColor),
  ]);
  for (const color of SPECIALIST_AVATAR_COLORS) {
    if (!taken.has(color)) return color;
  }
  // Palette exhausted — cycle friendly colors only (never heavy darks).
  return SPECIALIST_AVATAR_COLORS[used.length % SPECIALIST_AVATAR_COLORS.length] ?? "orange";
}

/** Colors already claimed by other bots (and reserved hub/nav tints). */
export function occupiedAgentColors(
  bots: readonly OpenBotBotSummary[],
  exceptBotId?: string | null,
): BotAvatarColor[] {
  const occupied: BotAvatarColor[] = [HUB_AVATAR_COLOR, NAVIGATOR_RESERVED_COLOR];
  for (const bot of bots) {
    if (exceptBotId && bot.id === exceptBotId) continue;
    if (!occupied.includes(bot.avatarColor)) occupied.push(bot.avatarColor);
  }
  return occupied;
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
  const byId = mainBotId ? bots.find((b) => b.id === mainBotId) : null;
  const byHub = bots.find((b) => {
    const name = b.name.trim().toLowerCase();
    const role = b.role.trim().toLowerCase();
    return name === "brokee" || role === "brokee hub";
  });
  // Prefer explicit hub identity over list order — createBot unshifts specialists to [0].
  const main = byId || byHub || bots[0] || null;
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
