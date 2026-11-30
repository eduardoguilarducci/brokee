import type { ReactNode, Ref } from "react";
import { BrowserHostSlot } from "../components/BrowserHostSlot";
import { RichMessage } from "../components/RichMessage";
import { AgentAvatar } from "../components/agents/AgentAvatar";
import type { AgentExecStatus } from "../state/openBotBots";
import type { ExecutionLogEntry } from "../state/executionAgents";

type Props = {
  urlHint: string;
  status: AgentExecStatus;
  hostActive: boolean;
  log: ExecutionLogEntry[];
  chatEndRef: Ref<HTMLDivElement>;
  composer: ReactNode;
  error?: string | null;
  /** Latest assistant narration while the embedded browser is still cold. */
  liveReply?: string | null;
};

function statusLine(status: AgentExecStatus, hostActive: boolean, urlHint: string): string {
  if (hostActive) return urlHint || "Browser session";
  if (status === "running") {
    return "Working — embedded preview appears when a tab opens (Codex may use computer-use first).";
  }
  if (status === "failed") return "Navigator failed.";
  if (status === "completed") return "Navigator finished — result should be on Brokee home.";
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
  const showSlot = hostActive || status === "running";

  return (
    <div className="browser-workspace no-drag">
      <div className="agent-workspace-header">
        <AgentAvatar
          size="toolbar-main"
          color="cyan"
          status={status}
          mood={status === "running" ? "thinking" : status === "failed" ? "error" : "idle"}
          label="Brokee Navigator"
        />
        <div className="titles">
          <strong>Brokee Navigator</strong>
          <div className="sub">{statusLine(status, hostActive, urlHint)}</div>
          <div className="sub">Reports results back to Brokee.</div>
        </div>
      </div>

      {showSlot ? (
        <BrowserHostSlot active={hostActive} />
      ) : (
        <p className="sub">Open a site from home chat, or wait for Brokee to start navigation.</p>
      )}

      {!hostActive && status === "running" && liveReply ? (
        <div className="browser-live-reply sub" aria-live="polite">
          {liveReply}
        </div>
      ) : null}

      <div className="chat chat-compact chat-rich" aria-live="polite">
        {log.length === 0 && status === "running" ? (
          <div className="bubble system">
            <div className="who">SYSTEM</div>
            <div>Navigator is running. Activity and the final answer also land on Brokee home.</div>
          </div>
        ) : null}
        {log.slice(-10).map((m) => (
          <div key={m.key} className={`bubble ${m.role}`}>
            <div className="who">
              {m.role === "user" ? "YOU" : m.role === "agent" ? "NAVIGATOR" : "SYSTEM"}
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
