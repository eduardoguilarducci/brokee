import type { MutableRefObject, ReactNode } from "react";
import { BrowserHostSlot } from "../components/BrowserHostSlot";
import { NavigatorTabs } from "../components/NavigatorTabs";
import { RichMessage } from "../components/RichMessage";
import { useDomain } from "../domain/domainStore";
import { StreamingReplyBubble } from "../hotui/StreamingReplyBubble";
import { AgentAvatar } from "../components/agents/AgentAvatar";
import { visibleChatTurns } from "../state/chatVisibility";
import type { AgentExecStatus } from "../state/openBotBots";
import type { ExecutionLogEntry } from "../state/executionAgents";

type Props = {
  urlHint: string;
  status: AgentExecStatus;
  hostActive: boolean;
  log: ExecutionLogEntry[];
  chatEndRef: MutableRefObject<HTMLDivElement | null>;
  composer: ReactNode;
  error?: string | null;
  /** Latest assistant narration while the embedded browser is still cold. */
  liveReply?: string | null;
};

function statusLine(status: AgentExecStatus, hostActive: boolean, urlHint: string): string {
  if (hostActive) return urlHint || "Browser session";
  if (status === "running") {
    return "Working — waiting for the embedded browser tab…";
  }
  if (status === "failed") return "Navigator failed.";
  if (status === "completed") return "Navigator finished — result should be on Amor home.";
  return urlHint || "No browser session yet.";
}

export function BrowserWorkspace({
  urlHint,
  status,
  hostActive,
  log,
  chatEndRef,
  composer,
  error,
  liveReply = null,
}: Props) {
  // Keep overlay bounds pinned for the whole Navigator visit. Flipping
  // active with hostActive caused hide→show blinks when the first tab landed.
  const slotActive = hostActive || status === "running" || status === "waiting";
  const navigatorTab = useDomain((s) => s.navigatorTab);
  const waitingForTab = !hostActive && status === "running";

  return (
    <div className="browser-workspace no-drag">
      <div className="agent-workspace-header browser-workspace-header">
        <AgentAvatar
          size="toolbar-main"
          color="cyan"
          status={status}
          mood={status === "running" ? "thinking" : status === "failed" ? "error" : "idle"}
          label="Amor Navigator"
        />
        <div className="titles">
          <strong>Amor Navigator</strong>
          <div className="sub browser-url-hint" title={statusLine(status, hostActive, urlHint)}>
            {statusLine(status, hostActive, urlHint)}
          </div>
          <div className="sub">Reports results back to Amor.</div>
        </div>
      </div>

      <NavigatorTabs />
      <div className="browser-host-frame">
        <BrowserHostSlot active={slotActive || navigatorTab === "crm"} />
        {waitingForTab && liveReply ? (
          <div className="browser-live-reply sub" aria-live="polite">
            {liveReply}
          </div>
        ) : null}
      </div>

      <div className="chat chat-compact chat-rich" aria-live="polite">
        {visibleChatTurns(log, 10).map((m) => (
          <div key={m.key} className={`bubble ${m.role === "system" ? "agent" : m.role}`}>
            <div className="who">{m.role === "user" ? "YOU" : "AMOR"}</div>
            <RichMessage text={m.text} rich={m.role === "agent"} />
          </div>
        ))}
        <StreamingReplyBubble who="AMOR" />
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
