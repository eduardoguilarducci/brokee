/** User-facing workspace selection — independent of telephony / agent ops. */

export type WorkspaceView =
  | { type: "home" }
  | { type: "calls" }
  | { type: "browser"; sessionId?: string }
  | { type: "lessons" }
  | { type: "agent"; botId: string }
  | { type: "agents" }
  | { type: "settings" }
  | { type: "post_call"; sessionId: string };

export function homeWorkspace(): WorkspaceView {
  return { type: "home" };
}

/** Telephony desk — dialer, recent contacts, live call + transcript. */
export function callsWorkspace(): WorkspaceView {
  return { type: "calls" };
}

/** @deprecated Prefer callsWorkspace() — kept for call-site migration. */
export function callWorkspace(_sessionId?: string): WorkspaceView {
  return callsWorkspace();
}

export function browserWorkspace(sessionId?: string): WorkspaceView {
  return { type: "browser", sessionId };
}

/** Teach-by-demo catalog and capture controls. */
export function lessonsWorkspace(): WorkspaceView {
  return { type: "lessons" };
}

export function agentWorkspace(botId: string): WorkspaceView {
  return { type: "agent", botId };
}

export function settingsWorkspace(): WorkspaceView {
  return { type: "settings" };
}

export function agentsWorkspace(): WorkspaceView {
  return { type: "agents" };
}

export function postCallWorkspace(sessionId: string): WorkspaceView {
  return { type: "post_call", sessionId };
}

export function isSameWorkspace(a: WorkspaceView, b: WorkspaceView): boolean {
  switch (a.type) {
    case "home":
      return b.type === "home";
    case "settings":
      return b.type === "settings";
    case "agents":
      return b.type === "agents";
    case "calls":
      return b.type === "calls";
    case "post_call":
      return b.type === "post_call" && b.sessionId === a.sessionId;
    case "browser":
      return b.type === "browser" && b.sessionId === a.sessionId;
    case "lessons":
      return b.type === "lessons";
    case "agent":
      return b.type === "agent" && b.botId === a.botId;
    default: {
      const _exhaustive: never = a;
      return _exhaustive;
    }
  }
}

/** Suggest Calls desk once when a call becomes active; never force-lock. */
export function suggestWorkspaceOnCallStart(
  current: WorkspaceView,
  callId: string | null,
  callJustStarted: boolean,
): WorkspaceView {
  if (!callJustStarted || !callId) return current;
  if (current.type === "calls") return current;
  return callsWorkspace();
}

export function suggestWorkspaceOnCallEnd(
  current: WorkspaceView,
  _terminalCallId: string | null,
): WorkspaceView {
  // Stay where we are (Calls desk keeps the CRM brief). No post-call hop.
  return current;
}
