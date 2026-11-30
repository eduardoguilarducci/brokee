import { CompanionAvatar, type AvatarMood } from "../CompanionAvatar";
import type { AgentExecStatus, BotAvatarColor } from "../../state/openBotBots";
import { tintForBotColor } from "../../state/openBotBots";
import { AgentStatusIndicator } from "./AgentStatusIndicator";

export type AgentAvatarSize = "sm" | "lg" | "toolbar-main" | "toolbar-sub";

type Props = {
  mood?: AvatarMood;
  size?: AgentAvatarSize;
  color?: BotAvatarColor | string;
  status?: AgentExecStatus;
  selected?: boolean;
  label?: string;
  className?: string;
};

function companionSize(size: AgentAvatarSize): "sm" | "lg" {
  return size === "lg" ? "lg" : "sm";
}

export function AgentAvatar({
  mood = "idle",
  size = "toolbar-sub",
  color = "blue",
  status = "idle",
  selected = false,
  label,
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

  return (
    <div
      className={`agent-avatar-wrap ${selected ? "is-selected" : ""} ${className}`.trim()}
      style={{ ["--agent-tint" as string]: tint }}
      title={label}
    >
      <CompanionAvatar
        mood={mood}
        size={companionSize(size)}
        className={`tinted ${sizeClass}`}
      />
      <AgentStatusIndicator status={status} />
    </div>
  );
}
