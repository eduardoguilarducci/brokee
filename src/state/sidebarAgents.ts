import type { AgentExecStatus, OpenBotBotSummary } from "./openBotBots";
import {
  NAVIGATOR_AVATAR_COLOR,
  NAVIGATOR_ID,
  mergeExecutionToolbar,
  type ExecutionAgent,
} from "./executionAgents";

export { NAVIGATOR_ID as BROWSER_NAVIGATOR_ID } from "./executionAgents";
export { isNavigatorId as isBrowserNavigator } from "./executionAgents";

/** @deprecated Prefer mergeExecutionToolbar — kept for call sites during migration. */
export function mergeToolbarSubAgents(
  openBotSubs: OpenBotBotSummary[],
  browserHostActive: boolean,
  executors: ExecutionAgent[] = [],
): OpenBotBotSummary[] {
  const list =
    browserHostActive && !executors.some((e) => e.id === NAVIGATOR_ID)
      ? [
          {
            id: NAVIGATOR_ID,
            kind: "navigator" as const,
            name: "Brokee Navigator",
            role: "Browser",
            status: "idle" as AgentExecStatus,
            avatarColor: NAVIGATOR_AVATAR_COLOR,
            log: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
          ...executors,
        ]
      : executors;
  return mergeExecutionToolbar(list, openBotSubs);
}
