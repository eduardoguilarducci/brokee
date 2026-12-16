import type { ReactNode } from "react";
import { Globe, GraduationCap } from "lucide-react";
import { CompanionAvatar, type AvatarMood } from "../CompanionAvatar";
import type { AgentExecStatus, BotAvatarColor, BotAvatarShape } from "../../state/openBotBots";
import { tintForBotColor } from "../../state/openBotBots";
import type { ToolbarAvatarVariant, ToolbarGlyph } from "../../state/toolbarPresentation";
import { AgentStatusIndicator } from "./AgentStatusIndicator";

export type AgentAvatarSize = "sm" | "lg" | "toolbar-main" | "toolbar-sub";

type Props = {
  mood?: AvatarMood;
  size?: AgentAvatarSize;
  color?: BotAvatarColor | string;
  status?: AgentExecStatus;
  selected?: boolean;
  label?: string;
  /** face = hub character; glyph = role icon; monogram = specialist initials. */
  variant?: ToolbarAvatarVariant;
  glyph?: ToolbarGlyph;
  monogram?: string;
  shape?: BotAvatarShape;
  className?: string;
};

function companionSize(size: AgentAvatarSize): "sm" | "lg" {
  return size === "lg" ? "lg" : "sm";
}

function GlyphIcon({ glyph }: { glyph: ToolbarGlyph }) {
  switch (glyph) {
    case "globe":
      return <Globe aria-hidden size={14} strokeWidth={2.25} />;
    case "graduation-cap":
      return <GraduationCap aria-hidden size={14} strokeWidth={2.25} />;
    default: {
      const _exhaustive: never = glyph;
      return _exhaustive;
    }
  }
}

export function AgentAvatar({
  mood = "idle",
  size = "toolbar-sub",
  color = "blue",
  status = "idle",
  selected = false,
  label,
  variant = "face",
  glyph = "globe",
  monogram = "?",
  shape = "blob",
  className = "",
}: Props) {
  const tint = tintForBotColor(color);
  const sizeClass =
    size === "toolbar-main"
      ? "size-toolbar-main"
      : size === "toolbar-sub"
        ? "size-toolbar-sub"
        : size === "sm"
          ? "size-sm"
          : "size-lg";

  let body: ReactNode;
  switch (variant) {
    case "face":
      body = (
        <CompanionAvatar
          mood={mood}
          size={companionSize(size)}
          shape={shape}
          className={`tinted ${sizeClass}`}
        />
      );
      break;
    case "glyph":
      body = (
        <div
          className={`agent-mark agent-mark-glyph ${sizeClass}`}
          role="img"
          aria-label={label || "Browser"}
        >
          <GlyphIcon glyph={glyph} />
        </div>
      );
      break;
    case "monogram":
      body = (
        <div
          className={`agent-mark agent-mark-monogram ${sizeClass}`}
          role="img"
          aria-label={label || monogram}
        >
          <span className="agent-mark-letters">{monogram}</span>
        </div>
      );
      break;
    default: {
      const _exhaustive: never = variant;
      return _exhaustive;
    }
  }

  return (
    <div
      className={`agent-avatar-wrap ${selected ? "is-selected" : ""} ${className}`.trim()}
      style={{ ["--agent-tint" as string]: tint }}
      title={label}
    >
      {body}
      <AgentStatusIndicator status={status} />
    </div>
  );
}
