import type { ReactNode, Ref } from "react";
import type { AgentExecStatus, OpenBotBotSummary } from "../state/openBotBots";
import { AgentAvatar } from "../components/agents/AgentAvatar";
import { RichMessage } from "../components/RichMessage";
import { moodFromAgent } from "../components/CompanionAvatar";
import { chatSpeakerLabel, visibleChatTurns } from "../state/chatVisibility";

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
  chatEndRef: Ref<HTMLDivElement>;
  composer: ReactNode;
  error?: string | null;
  onInterrupt?: () => void;
  canInterrupt?: boolean;
};

export function AgentWorkspace({
  bot,
  status,
  agentReply,
  chat,
  chatEndRef,
  composer,
  error,
  onInterrupt,
  canInterrupt = false,
}: Props) {
  const mood = moodFromAgent({
    listening: false,
    busy: status === "running",
    agentState: status === "failed" ? "error" : status === "running" ? "thinking" : "idle",
  });

  return (
    <div className="agent-workspace no-drag">
      <div className="agent-workspace-header">
        <AgentAvatar
          size="toolbar-main"
          color={bot.avatarColor}
          status={status}
          mood={mood}
          label={bot.name}
        />
        <div className="titles">
          <strong>{bot.name}</strong>
          <div className="sub">
            {bot.role || "OpenBot agent"}
            {status !== "idle" ? ` · ${status}` : ""}
          </div>
          {agentReply ? <div className="sub agent-workspace-reply">{agentReply}</div> : null}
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
        <div ref={chatEndRef} />
      </div>
      {composer}
      {error ? <div className="err">{error}</div> : null}
    </div>
  );
}
