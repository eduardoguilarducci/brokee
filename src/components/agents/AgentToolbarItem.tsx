import type { AgentExecStatus, BotAvatarColor } from "../../state/openBotBots";
import type { AvatarMood } from "../CompanionAvatar";
import { AgentAvatar } from "./AgentAvatar";

type Props = {
  id: string;
  label: string;
  color?: BotAvatarColor | string;
  status?: AgentExecStatus;
  selected?: boolean;
  size?: "toolbar-main" | "toolbar-sub";
  mood?: AvatarMood;
  onSelect: () => void;
};

export function AgentToolbarItem({
  id,
  label,
  color = "blue",
  status = "idle",
  selected = false,
  size = "toolbar-sub",
  mood = "idle",
  onSelect,
}: Props) {
  return (
    <button
      type="button"
      className={`agent-toolbar-item no-drag ${selected ? "is-selected" : ""}`}
      data-bot-id={id}
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onSelect}
    >
      <AgentAvatar
        size={size}
        color={color}
        status={status}
        selected={selected}
        mood={mood}
        label={label}
      />
    </button>
  );
}
