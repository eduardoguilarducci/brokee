import {
  useEffect,
  useState,
  type FormEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  isFriendlySpecialistColor,
  isHubIdentity,
  isReservedAgentColor,
  SPECIALIST_AVATAR_COLORS,
  tintForBotColor,
  type AgentExecStatus,
  type BotAvatarColor,
  type OpenBotBotSummary,
} from "../state/openBotBots";
import { isNavigatorId } from "../state/executionAgents";
import { AgentAvatar } from "../components/agents/AgentAvatar";
import { TypingBubble } from "../components/chat/TypingBubble";
import { RichMessage } from "../components/RichMessage";
import { StreamingReplyBubble } from "../hotui/StreamingReplyBubble";
import { useStreamingReply } from "../hotui/streamingReplyStore";
import { moodFromAgent } from "../components/CompanionAvatar";
import { chatSpeakerLabel, visibleChatTurns } from "../state/chatVisibility";
import { toolbarShapeFor } from "../state/toolbarPresentation";

type ChatTurn = {
  key: string;
  role: "user" | "agent" | "system";
  text: string;
};

type Props = {
  bot: OpenBotBotSummary;
  status: AgentExecStatus;
  agentReply: string;
  chat: ChatTurn[];
  chatEndRef: MutableRefObject<HTMLDivElement | null>;
  composer: ReactNode;
  error?: string | null;
  busy?: boolean;
  onInterrupt?: () => void;
  canInterrupt?: boolean;
  /** Colors already taken by other agents (plus reserved hub/nav). */
  occupiedColors?: readonly BotAvatarColor[];
  /** When set, specialist agents can rename and recolor. */
  onUpdateIdentity?: (input: {
    botId: string;
    name?: string;
    avatarColor?: BotAvatarColor;
  }) => Promise<unknown> | unknown;
};

function isSystemOwnedBot(bot: OpenBotBotSummary): boolean {
  if (isNavigatorId(bot.id)) return true;
  return isHubIdentity(bot.name, bot.role);
}

export function AgentWorkspace({
  bot,
  status,
  agentReply,
  chat,
  chatEndRef,
  composer,
  error,
  busy = false,
  onInterrupt,
  canInterrupt = false,
  occupiedColors = [],
  onUpdateIdentity,
}: Props) {
  const streaming = useStreamingReply();
  const mood = moodFromAgent({
    listening: false,
    busy: status === "running",
    agentState: status === "failed" ? "error" : status === "running" ? "thinking" : "idle",
  });
  const identityEditable = !!onUpdateIdentity && !isSystemOwnedBot(bot);
  const [draftName, setDraftName] = useState(bot.name);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftName(bot.name);
  }, [bot.id, bot.name]);

  async function commitName(event?: FormEvent) {
    event?.preventDefault();
    if (!identityEditable || !onUpdateIdentity) return;
    const next = draftName.trim();
    if (!next || next === bot.name) {
      setDraftName(bot.name);
      return;
    }
    setSaving(true);
    try {
      await onUpdateIdentity({ botId: bot.id, name: next });
    } finally {
      setSaving(false);
    }
  }

  async function selectColor(avatarColor: BotAvatarColor) {
    if (!identityEditable || !onUpdateIdentity) return;
    if (avatarColor === bot.avatarColor || isReservedAgentColor(avatarColor)) return;
    if (!isFriendlySpecialistColor(avatarColor)) return;
    if (occupiedColors.includes(avatarColor)) return;
    setSaving(true);
    try {
      await onUpdateIdentity({ botId: bot.id, avatarColor });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="agent-workspace no-drag">
      <div className="agent-workspace-header">
        <AgentAvatar
          size="toolbar-main"
          color={bot.avatarColor}
          status={status}
          mood={mood}
          label={bot.name}
          variant="face"
          shape={toolbarShapeFor(bot)}
        />
        <div className="titles">
          {identityEditable ? (
            <form className="agent-identity-name" onSubmit={(e) => void commitName(e)}>
              <label className="sr-only" htmlFor={`agent-name-${bot.id}`}>
                Agent name
              </label>
              <input
                id={`agent-name-${bot.id}`}
                className="input agent-identity-name-input"
                value={draftName}
                disabled={saving}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => void commitName()}
                maxLength={48}
              />
            </form>
          ) : (
            <strong>{bot.name}</strong>
          )}
          <div className="sub">
            {bot.role || "OpenBot agent"}
            {status !== "idle" ? ` · ${status}` : ""}
          </div>
          {agentReply ? <div className="sub agent-workspace-reply">{agentReply}</div> : null}
          {identityEditable ? (
            <div
              className="agent-color-swatches"
              role="radiogroup"
              aria-label="Agent color"
            >
              {SPECIALIST_AVATAR_COLORS.map((color) => {
                const selected = bot.avatarColor === color;
                const taken = !selected && occupiedColors.includes(color);
                return (
                  <button
                    key={color}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={taken ? `${color} (in use)` : color}
                    className={`agent-color-swatch ${selected ? "is-selected" : ""} ${
                      taken ? "is-taken" : ""
                    }`}
                    style={{ ["--agent-swatch" as string]: tintForBotColor(color) }}
                    disabled={saving || taken}
                    onClick={() => void selectColor(color)}
                  />
                );
              })}
            </div>
          ) : null}
        </div>
        {canInterrupt && onInterrupt ? (
          <button type="button" className="btn" onClick={onInterrupt}>
            Cancel turn
          </button>
        ) : null}
      </div>

      <div className="chat chat-compact chat-rich" aria-live="polite">
        {visibleChatTurns(chat).map((m) => (
          <div key={m.key} className={`bubble ${m.role === "system" ? "agent" : m.role}`}>
            <div className="who">
              {m.role === "user" ? "YOU" : bot.name.toUpperCase() || chatSpeakerLabel(m.role)}
            </div>
            <RichMessage text={m.text} rich={m.role === "agent"} />
          </div>
        ))}
        <StreamingReplyBubble who={(bot.name || "Agent").toUpperCase()} />
        {(busy || status === "running") && !(streaming.active && streaming.text) ? (
          <TypingBubble who={(bot.name || "Agent").toUpperCase()} />
        ) : null}
        <div
          ref={(node) => {
            chatEndRef.current = node;
          }}
        />
      </div>
      {composer}
      {error ? <div className="err">{error}</div> : null}
    </div>
  );
}
