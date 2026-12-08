import type { AgentExecStatus, BotAvatarColor, BotAvatarShape } from "../../state/openBotBots";
import type { ToolbarAvatarVariant, ToolbarGlyph } from "../../state/toolbarPresentation";
import type { AvatarMood } from "../CompanionAvatar";
import { AgentAvatar } from "./AgentAvatar";

type Props = {
  id: string;
  /** Accessible / tooltip label (may include role). */
  label: string;
  /** Short name shown under the avatar. */
  caption: string;
  color?: BotAvatarColor | string;
  status?: AgentExecStatus;
  selected?: boolean;
  size?: "toolbar-main" | "toolbar-sub";
  mood?: AvatarMood;
  variant?: ToolbarAvatarVariant;
  glyph?: ToolbarGlyph;
  monogram?: string;
  shape?: BotAvatarShape;
  onSelect: () => void;
};

export function AgentToolbarItem({
  id,
  label,
  caption,
  color = "blue",
  status = "idle",
  selected = false,
  size = "toolbar-sub",
  mood = "idle",
  variant = "face",
  glyph,
  monogram,
  shape = "blob",
  onSelect,
}: Props) {
  return (
    <button
      type="button"
      className={`agent-toolbar-item no-drag ${selected ? "is-selected" : ""}`}
      data-bot-id={id}
      data-variant={variant}
      data-shape={shape}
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
        variant={variant}
        glyph={glyph}
        monogram={monogram}
        shape={shape}
        label={label}
      />
      <span className="agent-toolbar-caption">{caption}</span>
    </button>
  );
}
