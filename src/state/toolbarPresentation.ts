/**
 * Presentation helpers for the right-rail agent toolbar.
 * Every agent uses the animated face mark; captions stay short and distinct.
 */

import {
  HUB_AVATAR_COLOR,
  HUB_AVATAR_SHAPE,
  LESSONS_RESERVED_COLOR,
  NAVIGATOR_RESERVED_COLOR,
  isFriendlySpecialistColor,
  isHubIdentity,
  pickNextAgentColor,
  type BotAvatarColor,
  type BotAvatarShape,
  type OpenBotBotSummary,
} from "./openBotBots";
import { isLessonsId, isNavigatorId } from "./executionAgents";

export type ToolbarAvatarVariant = "face" | "glyph" | "monogram";

export type ToolbarGlyph = "globe" | "graduation-cap";

export type ToolbarItemPresentation = {
  caption: string;
  variant: ToolbarAvatarVariant;
  glyph?: ToolbarGlyph;
  monogram?: string;
  color: BotAvatarColor;
  shape: BotAvatarShape;
};

/** Funny silhouettes for specialists — hub keeps Amor heart. */
const SPECIALIST_SHAPES: readonly BotAvatarShape[] = [
  "pebble",
  "squircle",
  "tablet",
  "wedge",
  "hex",
  "cloud",
  "teardrop",
];

/** Friendly short names for known agents (fits the narrow rail). */
const CAPTION_ALIASES: Record<string, string> = {
  amor: "Amor",
  "amor hub": "Amor",
  brokee: "Amor",
  "brokee hub": "Amor",
  "amor navigator": "Navigator",
  "amor lessons": "Lessons",
  "brokee navigator": "Navigator",
  "brokee lessons": "Lessons",
  "quote scout": "Quoter",
  "renewal specialist": "Renewer",
  renewal: "Renewer",
};

/** Short rail label that fits ~68px without cryptic truncation. */
export function toolbarCaption(name: string, opts?: { navigator?: boolean }): string {
  if (opts?.navigator) return "Navigator";
  const trimmed = name.trim();
  if (!trimmed) return "Agent";
  const lower = trimmed.toLowerCase();
  const aliased = CAPTION_ALIASES[lower];
  if (aliased) return aliased;

  // Prefer first meaningful word when it fits; otherwise initials.
  const words = trimmed.split(/\s+/).filter(Boolean);
  const first = words[0] || trimmed;
  if (first.length <= 8) return first;
  if (words.length >= 2) {
    const initials = words
      .slice(0, 2)
      .map((w) => w[0] || "")
      .join("")
      .toUpperCase();
    if (initials.length >= 2) return initials;
  }
  return `${first.slice(0, 7)}…`;
}

/** 1–2 letter mark — kept for workspace headers / legacy callers. */
export function toolbarMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) {
    const w = words[0];
    return w.slice(0, Math.min(2, w.length)).toUpperCase();
  }
  return `${words[0][0] || ""}${words[1][0] || ""}`.toUpperCase();
}

/** Stable funny form per agent identity. */
export function toolbarShapeFor(
  bot: OpenBotBotSummary,
  opts?: { home?: boolean },
): BotAvatarShape {
  if (opts?.home) return HUB_AVATAR_SHAPE;
  if (isNavigatorId(bot.id)) return "cloud";
  if (isLessonsId(bot.id)) return "hex";

  const key = toolbarCaption(bot.name).toLowerCase();
  switch (key) {
    case "amor":
      return HUB_AVATAR_SHAPE;
    case "navigator":
      return "cloud";
    case "lessons":
      return "hex";
    case "reviewer":
      return "hex";
    case "quoter":
      return "teardrop";
    case "renewer":
      return "wedge";
    default: {
      let hash = 0;
      for (let i = 0; i < bot.name.length; i += 1) {
        hash = (hash * 31 + bot.name.charCodeAt(i)) >>> 0;
      }
      return SPECIALIST_SHAPES[hash % SPECIALIST_SHAPES.length] ?? "pebble";
    }
  }
}

/**
 * Assign distinct specialist colors for display (and optional persist).
 * Hub stays blue; Navigator stays cyan; Lessons stays magenta; specialists never share those or each other.
 */
export function rematchSpecialistColors(
  bots: OpenBotBotSummary[],
  mainBotId: string | null,
): OpenBotBotSummary[] {
  const hubId =
    mainBotId ||
    bots.find((b) => {
      const name = b.name.trim().toLowerCase();
      const role = b.role.trim().toLowerCase();
      return isHubIdentity(name, role);
    })?.id ||
    null;

  const used: BotAvatarColor[] = [
    HUB_AVATAR_COLOR,
    NAVIGATOR_RESERVED_COLOR,
    LESSONS_RESERVED_COLOR,
  ];
  return bots.map((bot) => {
    if (bot.id === hubId) {
      return bot.avatarColor === HUB_AVATAR_COLOR
        ? bot
        : { ...bot, avatarColor: HUB_AVATAR_COLOR };
    }
    if (isNavigatorId(bot.id)) {
      return bot.avatarColor === NAVIGATOR_RESERVED_COLOR
        ? bot
        : { ...bot, avatarColor: NAVIGATOR_RESERVED_COLOR };
    }
    if (isLessonsId(bot.id)) {
      return bot.avatarColor === LESSONS_RESERVED_COLOR
        ? bot
        : { ...bot, avatarColor: LESSONS_RESERVED_COLOR };
    }
    let color = bot.avatarColor;
    if (
      color === HUB_AVATAR_COLOR ||
      color === NAVIGATOR_RESERVED_COLOR ||
      color === LESSONS_RESERVED_COLOR ||
      !isFriendlySpecialistColor(color) ||
      used.includes(color)
    ) {
      color = pickNextAgentColor(used);
    }
    used.push(color);
    return color === bot.avatarColor ? bot : { ...bot, avatarColor: color };
  });
}

export function presentToolbarBot(
  bot: OpenBotBotSummary,
  opts?: { home?: boolean },
): ToolbarItemPresentation {
  if (opts?.home) {
    return {
      caption: "Amor",
      variant: "face",
      color: HUB_AVATAR_COLOR,
      shape: HUB_AVATAR_SHAPE,
    };
  }
  if (isNavigatorId(bot.id)) {
    return {
      caption: "Navigator",
      variant: "face",
      color: NAVIGATOR_RESERVED_COLOR,
      shape: "cloud",
    };
  }
  if (isLessonsId(bot.id)) {
    return {
      caption: "Lessons",
      variant: "glyph",
      glyph: "graduation-cap",
      color: LESSONS_RESERVED_COLOR,
      shape: "hex",
    };
  }
  return {
    caption: toolbarCaption(bot.name),
    variant: "face",
    color: bot.avatarColor,
    shape: toolbarShapeFor(bot),
  };
}
