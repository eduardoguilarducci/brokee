import type { OpenBotBrowserTab } from "../agent/openbotBridge";
import type {
  BrowserProgress,
  CallView,
  CatalogLesson,
  CustomerProfile,
  InsightsSnapshot,
  Quote,
  QuoteCompare,
} from "../api/client";
import type { TranscriptLine } from "../components/LiveTranscript";
import type { Lesson } from "../lessons/schema";
import type {
  AgentUIState,
  BrowserUIState,
  TabId,
  TranscriptionUIState,
} from "../machines/presentation";
import { createSelectableStore, useSelectableStore } from "../state/selectableStore";
import type { ChatTurn } from "../state/chatTurns";
import type { CrmGatherSnapshot } from "../state/crmScrapeSimulation";
import type { CrmLookupSnapshot } from "../crm/crmLookupState";
import type { NewClientDraft } from "../crm/newContact";
import type { CallSaveDraft } from "../crm/callSave";
import type { CustomerContext } from "../memory/types";
import {
  createLessonsAgent,
  createNavigatorAgent,
  type ExecutionAgent,
} from "../state/executionAgents";
import type { AgentExecStatus, OpenBotBotSummary } from "../state/openBotBots";
import type { LessonCapturePhase, LessonPermissions } from "../workspaces/LessonsWorkspace";
import type { SpeechRecognitionState } from "../hooks/useSpeechRecognition";

/**
 * Domain — call, chat, bots, lessons, backend. High-churn HotUI fields stay out.
 * Chrome (workspace / panel / presentation) lives in chromeStore.
 */
export type DomainState = {
  backendURL: string;
  apiToken: string;
  mediaStatus: string | null;
  audioAdapter: string;
  backendOK: boolean | null;
  wsOK: boolean;
  listening: boolean;
  call: CallView | null;
  terminalCall: CallView | null;
  tab: TabId;
  lines: TranscriptLine[];
  chat: ChatTurn[];
  agentState: AgentUIState;
  agentReply: string;
  browserProgress: BrowserProgress | null;
  browser: BrowserUIState;
  txState: TranscriptionUIState;
  insights: InsightsSnapshot | null;
  quotes: Quote[];
  compare: QuoteCompare | null;
  ptt: boolean;
  busy: boolean;
  error: string | null;
  speakReplies: boolean;
  profile: CustomerProfile | null;
  crmGather: CrmGatherSnapshot | null;
  /** Live caller lookup in the broker's web CRM (Goal 1). */
  crmLookup: CrmLookupSnapshot | null;
  /** Which Navigator tab is in front: the broker's CRM or the agent browser. */
  navigatorTab: "crm" | "agent";
  /** Caller not in the CRM: draft of the new client, held in Amor until the broker saves (I-21). */
  newClient: NewClientDraft | null;
  /** Existing customer: what to save back into the CRM at hang-up (changes, note, task). */
  callSave: CallSaveDraft | null;
  /** What Amor remembers about this caller from earlier calls (local data folder). */
  customerMemory: CustomerContext | null;
  brokerQuoteNumber: string | null;
  bots: OpenBotBotSummary[];
  mainBotId: string | null;
  mainBot: OpenBotBotSummary | null;
  subBots: OpenBotBotSummary[];
  activeBotId: string | null;
  activeTurnId: string | null;
  /** Bot that owns the in-flight OpenBot turn. */
  activeTurnBotId: string | null;
  botStatuses: Record<string, AgentExecStatus>;
  browserTabs: OpenBotBrowserTab[];
  browserReveal: boolean;
  browserAgentStatus: AgentExecStatus;
  executors: ExecutionAgent[];
  navigatorAgent: ExecutionAgent | null;
  lessonCapture: LessonCapturePhase;
  lessonCatalog: CatalogLesson[];
  lessonPermissions: LessonPermissions;
  lessonPermissionHint: string | null;
  lessonTccAppName: string;
  lessonAmorAppPath: string | null;
  runningLessonId: string | null;
  lessonTitle: string;
  activeLessonId: string | null;
  lessonElapsedMs: number;
  lessonEventCount: number;
  lastLesson: Lesson | null;
  lessonError: string | null;
  lessonPendingUpload: boolean;
  fullAccessWarning: boolean;
  consentDismissed: boolean;
  createBusy: boolean;
  callActive: boolean;
  browserHostActive: boolean;
  browserVisible: boolean;
  durationStartMs: number | null;
  durationEndMs: number | null;
  commandTargetBotId: string | null;
  speechState: SpeechRecognitionState;
  speechSupported: boolean;
  speechError: string | null;
};

const initialChat: ChatTurn[] = [
  {
    key: "welcome",
    role: "agent",
    text: "Ask me anything. Use Calls to dial, or send a link and I’ll browse for you.",
    source: "main",
  },
];

export const domainStore = createSelectableStore<DomainState>({
  backendURL: "http://127.0.0.1:8080",
  apiToken: "",
  mediaStatus: null,
  audioAdapter: "",
  backendOK: null,
  wsOK: false,
  listening: false,
  call: null,
  terminalCall: null,
  tab: "conversation",
  lines: [],
  chat: initialChat,
  agentState: "idle",
  agentReply: "Ready — ask Amor, or open Calls to dial.",
  browserProgress: null,
  browser: "idle",
  txState: "off",
  insights: null,
  quotes: [],
  compare: null,
  ptt: false,
  busy: false,
  error: null,
  speakReplies: false,
  profile: null,
  crmGather: null,
  crmLookup: null,
  navigatorTab: "agent",
  newClient: null,
  callSave: null,
  customerMemory: null,
  brokerQuoteNumber: null,
  bots: [],
  mainBotId: null,
  mainBot: null,
  subBots: [],
  activeBotId: null,
  activeTurnId: null,
  activeTurnBotId: null,
  botStatuses: {},
  browserTabs: [],
  browserReveal: false,
  browserAgentStatus: "idle",
  executors: [createNavigatorAgent(Date.now(), "idle"), createLessonsAgent(Date.now(), "idle")],
  navigatorAgent: null,
  lessonCapture: "idle",
  lessonCatalog: [],
  lessonPermissions: {
    screenRecording: false,
    accessibility: false,
    screenStatus: "unknown",
    accessibilityStatus: "unknown",
    screenCaptureProbeOk: false,
  },
  lessonPermissionHint: null,
  lessonTccAppName: "Amor",
  lessonAmorAppPath: null,
  runningLessonId: null,
  lessonTitle: "Untitled lesson",
  activeLessonId: null,
  lessonElapsedMs: 0,
  lessonEventCount: 0,
  lastLesson: null,
  lessonError: null,
  lessonPendingUpload: false,
  fullAccessWarning: true,
  consentDismissed: false,
  createBusy: false,
  callActive: false,
  browserHostActive: false,
  browserVisible: false,
  durationStartMs: null,
  durationEndMs: null,
  commandTargetBotId: null,
  speechState: "idle",
  speechSupported: true,
  speechError: null,
});

export function useDomain<S>(
  selector: (state: DomainState) => S,
  isEqual?: (a: S, b: S) => boolean,
): S {
  return useSelectableStore(domainStore, selector, isEqual);
}
