import type { AgentExecStatus } from "../../state/openBotBots";

type Props = {
  status: AgentExecStatus;
  className?: string;
};

export function AgentStatusIndicator({ status, className = "" }: Props) {
  // Activity pulse only while actively working (color from --agent-tint).
  if (status !== "running" && status !== "waiting") return null;
  return (
    <span
      className={`agent-status-dot status-${status} ${className}`.trim()}
      aria-hidden
      data-status={status}
    />
  );
}
