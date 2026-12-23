import type { FollowUp } from "../crm/callChanges";
import type { MutableRefObject } from "react";
import type { WorkspaceView } from "../state/workspaceNavigation";
import type { TabId } from "../machines/presentation";
import type { ChatTurn } from "../state/chatTurns";
import type { BotAvatarColor, BotAvatarShape } from "../state/openBotBots";
import type { OpenBotBotSummary } from "../state/openBotBots";

/**
 * Imperative actions written by CompanionRuntime. Components call these
 * without subscribing to Domain/Chrome snapshots.
 */
export type CompanionActions = {
  runCommand: (raw: string, targetBotId?: string | null) => Promise<void>;
  interruptAgent: () => Promise<void>;
  toggleMute: () => Promise<void>;
  hangup: () => Promise<void>;
  togglePTT: (start: boolean) => Promise<void>;
  dismissPostCall: () => void;
  dismissEndedCall: () => void;
  openPanel: () => void;
  collapseToAvatar: () => void;
  toggleVoice: () => void;
  navigateHome: () => void;
  navigateSettings: () => void;
  navigateAgents: () => void;
  navigateBot: (botId: string) => void;
  navigateCall: () => void;
  navigateCalls: () => void;
  navigateBrowser: () => void;
  /** Show the broker's CRM (the caller's record, or its sign-in page) in Amor's browser. */
  openCrmRecord: () => void;
  /** Broker picked who is on the call when several CRM contacts share the number. */
  pickCrmCandidate: (name: string) => void;
  /** Bring a Navigator tab to the front: the broker's CRM or the agent browser. */
  showNavigatorTab: (tab: "crm" | "agent") => void;
  /** Show or hide the Navigator beside the call (wider window). */
  setNavigatorSide: (on: boolean) => void;
  /** New client draft (I-21): the broker corrected or typed a field. */
  editNewClientField: (key: string, value: string) => void;
  /** New client draft (I-21): the broker pressed Save; only now is the CRM written. */
  saveNewClient: () => void;
  /** Hang-up panel (existing customer): tick / edit changes, edit the note and task, save. */
  toggleCallChange: (key: string) => void;
  editCallChange: (key: string, value: string) => void;
  setCallNote: (note: string) => void;
  setCallTask: (task: FollowUp | null, on: boolean) => void;
  saveCall: () => void;
  keepCallInAmor: () => void;
  revealCallData: (callId?: string | null) => void;
  navigateLessons: () => void;
  navigateExecutor: (id: string) => void;
  startLesson: () => Promise<void>;
  stopLesson: () => Promise<void>;
  discardLesson: () => Promise<void>;
  addLessonMarker: () => Promise<void>;
  refreshLessons: () => Promise<void>;
  runLesson: (lessonId: string, values?: Record<string, string>) => Promise<void>;
  cancelLessonRun: () => Promise<void>;
  refreshLessonPermissions: () => Promise<void>;
  requestLessonPermission: (kind: "screen-recording" | "accessibility") => Promise<void>;
  startLessonPermissionAppDrag: () => void | Promise<void>;
  showLessonPermissionAppInFinder: () => void | Promise<void>;
  createBot: () => Promise<void>;
  createSpecialistBot: (input: {
    name: string;
    role: string;
    description: string;
    avatarColor?: BotAvatarColor;
    avatarShape?: BotAvatarShape;
  }) => Promise<OpenBotBotSummary | null>;
  updateBot: (input: {
    botId: string;
    name?: string;
    role?: string;
    description?: string;
    avatarColor?: BotAvatarColor;
    avatarShape?: BotAvatarShape;
  }) => Promise<unknown>;
  deleteBot: (botId: string) => Promise<void>;
  pushChat: (role: ChatTurn["role"], text: string, source?: ChatTurn["source"]) => void;
  setTab: (tab: TabId) => void;
  setSpeakReplies: (value: boolean | ((prev: boolean) => boolean)) => void;
  setConsentDismissed: (value: boolean | ((prev: boolean) => boolean)) => void;
  setLessonTitle: (title: string) => void;
  setWorkspace: (workspace: WorkspaceView | ((prev: WorkspaceView) => WorkspaceView)) => void;
  chatEndRef: MutableRefObject<HTMLDivElement | null>;
};

const slot: { current: CompanionActions | null } = { current: null };

export function setCompanionActions(actions: CompanionActions): void {
  slot.current = actions;
}

export function getCompanionActions(): CompanionActions {
  const actions = slot.current;
  if (!actions) {
    throw new Error("Companion actions not ready — CompanionRuntime must mount first.");
  }
  return actions;
}

/** Stable accessor for event handlers; safe after first runtime paint. */
export function useCompanionActions(): CompanionActions {
  return getCompanionActions();
}
