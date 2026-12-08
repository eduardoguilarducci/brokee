import type { AgentExecStatus, BotAvatarColor, OpenBotBotSummary } from "./openBotBots";

/** Sidebar executors that act and report back to the main Brokee hub. */
export type ExecutionKind = "navigator";

export type ExecutionAgent = {
  id: string;
  kind: ExecutionKind;
  name: string;
  role: string;
  status: AgentExecStatus;
  avatarColor: BotAvatarColor;
  /** Live activity for the executor workspace (not the hub transcript). */
  log: ExecutionLogEntry[];
  createdAt: number;
  updatedAt: number;
};

export type ExecutionLogEntry = {
  key: string;
  role: "user" | "agent" | "system";
  text: string;
  at: number;
};

export const NAVIGATOR_ID = "brokee-navigator";

/** Modern teal — never hub Electric Blue (toolbar + working pulse). */
export const NAVIGATOR_AVATAR_COLOR: BotAvatarColor = "cyan";

export function createNavigatorAgent(
  now = Date.now(),
  status: AgentExecStatus = "idle",
): ExecutionAgent {
  return {
    id: NAVIGATOR_ID,
    kind: "navigator",
    name: "Brokee Navigator",
    role: "Browser",
    status,
    avatarColor: NAVIGATOR_AVATAR_COLOR,
    log: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function executionToToolbarBot(agent: ExecutionAgent): OpenBotBotSummary {
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    threadId: null,
    avatarShape: "blob",
    avatarColor: agent.avatarColor,
  };
}

export function isNavigatorId(id: string): boolean {
  return id === NAVIGATOR_ID;
}

export function appendExecutionLog(
  agent: ExecutionAgent,
  role: ExecutionLogEntry["role"],
  text: string,
  now = Date.now(),
): ExecutionAgent {
  const entry: ExecutionLogEntry = {
    key: `${agent.id}-${role}-${now}-${agent.log.length}`,
    role,
    text,
    at: now,
  };
  return {
    ...agent,
    log: [...agent.log, entry],
    updatedAt: now,
  };
}

export function withExecutionStatus(
  agent: ExecutionAgent,
  status: AgentExecStatus,
  now = Date.now(),
): ExecutionAgent {
  return { ...agent, status, updatedAt: now };
}

/** Toolbar middle list: Navigator always first, then other executors, then OpenBot subs. */
export function mergeExecutionToolbar(
  executors: ExecutionAgent[],
  openBotSubs: OpenBotBotSummary[],
): OpenBotBotSummary[] {
  const hasNavigator = executors.some((e) => e.id === NAVIGATOR_ID);
  const ordered = hasNavigator ? executors : [createNavigatorAgent(), ...executors];
  const execBots = ordered.map(executionToToolbarBot);
  const execIds = new Set(execBots.map((b) => b.id));
  return [...execBots, ...openBotSubs.filter((b) => !execIds.has(b.id))];
}

export function hubResultFromExecutor(agent: ExecutionAgent, result: string): string {
  const trimmed = result.trim();
  if (!trimmed) return `${agent.name} finished.`;
  return trimmed;
}
