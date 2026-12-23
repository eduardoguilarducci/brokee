import { contextBridge, ipcRenderer } from "electron";
import type { LearnedView } from "./workdayService";
import type { WatchStatus } from "./workdayRecorder";
import type { LlmSettingsPatch, LlmSettingsView } from "../src/lessons/modelSettings";
import type { CrmSettingsView } from "../src/crm/crmSettings";
import type { LookupResult, LookupStep } from "../src/crm/lookupRunner";
import type { CreateContactResult, NewContactFormResult } from "../src/crm/contactCreator";
import type { FillValue } from "../src/crm/newContact";
import type { RecordChange, UpdateRecordResult } from "../src/crm/recordUpdater";
import type { FollowUp } from "../src/crm/callChanges";
import type { CallCapture, CallOutcome, CustomerContext } from "../src/memory/types";

export type CrmLookupRequest = {
  lookupId: string;
  phone?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  openRecord?: boolean;
  /** The phone was already searched on this call. */
  skipPhone?: boolean;
};
export type CrmLookupReply = LookupResult & { lookupId: string; crmUrl: string };
export type CrmProgress = { lookupId: string; steps: LookupStep[]; elapsedMs: number };
export type NavEventPayload = { requestId: string; event: import("../src/navigation/types").NavigationEvent };

export type CompanionChrome = "float" | "panel";
export type CursorClientPoint = { x: number; y: number };
export type ThemePreference = "light" | "dark" | "system";

export type CompanionAPI = {
  getConfig: () => Promise<{
    backendURL: string;
    apiToken: string;
    mode: string;
    simulated: boolean;
    agentRuntime: "openbot";
    fullAccessWarning: boolean;
  }>;
  backendStatus: () => Promise<{ ok: boolean; url: string; spawned: boolean }>;
  resize: (width: number, height: number) => Promise<void>;
  setAlwaysOnTop: (enabled: boolean) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  moveBy: (dx: number, dy: number) => Promise<void>;
  setChrome: (mode: CompanionChrome) => Promise<void>;
  /** Atomic chrome + size — preferred for minimize/expand so the window does not hop twice. */
  setShell: (payload: {
    mode: CompanionChrome;
    width: number;
    height: number;
  }) => Promise<void>;
  getCursorClientPoint: () => Promise<CursorClientPoint | null>;
  setBrowserOverlayBounds: (bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null) => Promise<void>;
  getTheme: () => Promise<ThemePreference>;
  setTheme: (preference: ThemePreference) => Promise<ThemePreference>;
  onThemeChanged: (listener: (preference: ThemePreference) => void) => () => void;
  getLlmSettings: () => Promise<LlmSettingsView>;
  setLlmSettings: (patch: LlmSettingsPatch) => Promise<LlmSettingsView>;
};

export type LessonRunProgress = {
  lessonId: string;
  phase: "running" | "completed" | "failed" | "cancelled";
  message: string;
  step?: number;
  model?: string;
};

export type LessonRunResult = {
  ok: boolean;
  cancelled: boolean;
  message: string;
  steps: number;
};

export type VoiceeAgentAPI = {
  getStatus: () => Promise<unknown>;
  listBots: () => Promise<unknown>;
  ensureDefaultBot: () => Promise<unknown>;
  createBot: (input?: {
    id?: string;
    name?: string;
    role?: string;
    description?: string;
    model?: string;
    reasoningEffort?: string;
    avatarColor?: string;
    avatarShape?: string;
  }) => Promise<unknown>;
  updateBot: (input: {
    botId: string;
    name?: string;
    role?: string;
    description?: string;
    avatarColor?: string;
    avatarShape?: string;
  }) => Promise<unknown>;
  deleteBot: (botId: string) => Promise<void>;
  sendMessage: (input: {
    botId: string;
    text: string;
  }) => Promise<unknown>;
  listQueue: (botId: string) => Promise<unknown>;
  setQueuePaused: (input: { botId: string; paused: boolean }) => Promise<void>;
  interrupt: (input: { botId: string; turnId: string }) => Promise<void>;
  openBrowser: (url: string, opts?: { fresh?: boolean }) => Promise<unknown>;
  readActivePageText: () => Promise<{ text: string }>;
  onEvent: (listener: (event: unknown) => void) => () => void;
  lessonStatus: () => Promise<{
    phase: "idle" | "recording" | "stopped";
    lessonId: string | null;
    title: string;
    startedAt: number | null;
    eventCount: number;
    elapsedMs: number;
  }>;
  lessonStart: (input?: { title?: string }) => Promise<{
    phase: "idle" | "recording" | "stopped";
    lessonId: string | null;
    title: string;
    startedAt: number | null;
    eventCount: number;
    elapsedMs: number;
  }>;
  lessonStop: () => Promise<{
    ok: boolean;
    pending: boolean;
    error?: string;
    catalog?: unknown;
    lesson?: unknown;
    title?: string;
    lessonId?: string;
  }>;
  lessonDiscard: (input?: { lessonId?: string }) => Promise<{ ok: boolean }>;
  lessonMarker: (input?: { note?: string }) => Promise<unknown>;
  lessonList: () => Promise<{ lessons: unknown[]; source: "hub" | "cache" }>;
  lessonRefresh: () => Promise<{
    lessons: unknown[];
    source: "hub" | "cache";
    error?: string;
  }>;
  lessonGetSkill: (input: { lessonId: string }) => Promise<{
    lessonId: string;
    skillMarkdown: string;
    source: "hub" | "cache";
  }>;
  lessonRun: (input: { lessonId: string; values?: Record<string, string> }) => Promise<LessonRunResult>;
  lessonCancelRun: () => Promise<{ ok: boolean }>;
  onLessonRunProgress: (listener: (progress: LessonRunProgress) => void) => () => void;
  watchStatus: () => Promise<WatchStatus>;
  watchStart: () => Promise<WatchStatus>;
  watchPause: () => Promise<WatchStatus>;
  watchResume: () => Promise<WatchStatus>;
  watchLearn: () => Promise<LearnedView[]>;
  watchLearned: () => Promise<LearnedView[]>;
  watchDismiss: (input: { id: string }) => Promise<LearnedView[]>;
  watchSave: (input: { id: string; title?: string }) => Promise<{ lessonId: string; pending: boolean; learned: LearnedView[] }>;
  watchFrame: (input: { name: string }) => Promise<string | null>;
  watchSetPrivateApps: (input: { apps: string[] }) => Promise<WatchStatus>;
  watchDeleteRaw: () => Promise<WatchStatus>;
  watchDeleteAll: () => Promise<WatchStatus>;
  onWatchChanged: (listener: (status: WatchStatus) => void) => () => void;
  getPermissions: () => Promise<{
    screenRecording: string;
    accessibility: string;
    prerequisites: { screenRecording: boolean; accessibility: boolean };
    tccAppName: string;
    execPath: string;
    hint: string;
    amorAppPath: string;
    screenCaptureProbeOk: boolean;
  }>;
  requestPermission: (input: {
    permission: "screen-recording" | "accessibility";
  }) => Promise<{
    screenRecording: string;
    accessibility: string;
    prerequisites: { screenRecording: boolean; accessibility: boolean };
    tccAppName: string;
    execPath: string;
    hint: string;
    amorAppPath: string;
    screenCaptureProbeOk: boolean;
  }>;
  revealPermissionApp: (input?: {
    permission?: "screen-recording" | "accessibility";
  }) => Promise<{
    screenRecording: string;
    accessibility: string;
    prerequisites: { screenRecording: boolean; accessibility: boolean };
    tccAppName: string;
    execPath: string;
    hint: string;
    amorAppPath: string;
    screenCaptureProbeOk: boolean;
  }>;
  showPermissionAppInFinder: () => Promise<{
    screenRecording: string;
    accessibility: string;
    prerequisites: { screenRecording: boolean; accessibility: boolean };
    tccAppName: string;
    execPath: string;
    hint: string;
    amorAppPath: string;
    screenCaptureProbeOk: boolean;
  }>;
  startPermissionAppDrag: () => void;
  /** Broker's web CRM: address, connection, caller lookup (Goal 1). */
  crmGetSettings: () => Promise<CrmSettingsView>;
  crmSetUrl: (url: string) => Promise<CrmSettingsView>;
  crmForgetRecipe: () => Promise<CrmSettingsView>;
  crmLookup: (input: CrmLookupRequest) => Promise<CrmLookupReply>;
  crmCancel: () => Promise<void>;
  /** New client (I-21): read the CRM's New contact form (types nothing). */
  crmNewContactForm: () => Promise<NewContactFormResult>;
  /** Quote the caller's name from the transcript. Empty when the model can't point at words that were said. */
  crmHearName: (input: { turns: Array<{ direction: string; text: string }> }) => Promise<{ firstName?: string; lastName?: string } | null>;
  /** New client (I-21): only after the broker pressed Save in Amor. */
  crmCreateContact: (input: { values: FillValue[]; name: string }) => Promise<CreateContactResult>;
  /** Save the call back into an existing record: only after the broker pressed Save in Amor. */
  crmUpdateRecord: (input: { recordUrl: string; name: string; changes: RecordChange[]; note: string | null; task: FollowUp | null }) => Promise<UpdateRecordResult>;
  /** Show the CRM view in the browser slot (true) or hand the slot back (false). */
  crmReveal: (on: boolean) => Promise<CrmSettingsView>;
  /** Amor's memory (local data folder): keep a call at hang-up, then what the broker saved. */
  memoryRecordCall: (input: CallCapture) => Promise<{ callId: string; dir: string; customerId: string | null }>;
  memorySaveOutcome: (input: CallOutcome) => Promise<{ customerId: string | null; dir: string | null }>;
  memoryContext: (input: { crmRecordUrl?: string | null; phone?: string | null; name?: string | null }) => Promise<CustomerContext | null>;
  /** Open the data folder (or one call's folder) in Finder. */
  memoryReveal: (callId?: string | null) => Promise<{ path: string }>;
  /** Adaptive navigation engine (only when Amor runs with AMOR_NAV_ENGINE=1). */
  navStart: (input: { objective: string; inputs: Record<string, string>; url?: string }) => Promise<{ id: string }>;
  navCancel: (id: string) => Promise<boolean>;
  navApprove: (approvalId: string, ok: boolean) => Promise<boolean>;
  navResume: (id: string, done: boolean) => Promise<boolean>;
  navSummary: () => Promise<unknown>;
  onNavEvent: (listener: (payload: NavEventPayload) => void) => () => void;
  onCrmProgress: (listener: (progress: CrmProgress) => void) => () => void;
  onCrmStatus: (listener: (status: CrmSettingsView) => void) => () => void;
};

const companion: CompanionAPI = {
  getConfig: () => ipcRenderer.invoke("companion:get-config"),
  backendStatus: () => ipcRenderer.invoke("companion:backend-status"),
  resize: (width, height) => ipcRenderer.invoke("companion:resize", { width, height }),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke("companion:set-always-on-top", enabled),
  openExternal: (url) => ipcRenderer.invoke("companion:open-external", url),
  // send, not invoke — invoke queues behind the main process and the window keeps sliding after release
  moveBy: (dx, dy) => {
    ipcRenderer.send("companion:move-by", { dx, dy });
    return Promise.resolve();
  },
  setChrome: (mode) => ipcRenderer.invoke("companion:set-chrome", mode),
  setShell: (payload) => ipcRenderer.invoke("companion:set-shell", payload),
  getCursorClientPoint: () => ipcRenderer.invoke("companion:cursor-client-point"),
  setBrowserOverlayBounds: (bounds) =>
    ipcRenderer.invoke("companion:set-browser-bounds", bounds),
  getTheme: () => ipcRenderer.invoke("companion:get-theme"),
  setTheme: (preference) => ipcRenderer.invoke("companion:set-theme", preference),
  onThemeChanged: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, preference: ThemePreference) =>
      listener(preference);
    ipcRenderer.on("companion:theme-changed", handler);
    return () => ipcRenderer.removeListener("companion:theme-changed", handler);
  },
  getLlmSettings: () => ipcRenderer.invoke("companion:get-llm-settings"),
  setLlmSettings: (patch) => ipcRenderer.invoke("companion:set-llm-settings", patch),
};

const agent: VoiceeAgentAPI = {
  getStatus: () => ipcRenderer.invoke("agent:get-status"),
  listBots: () => ipcRenderer.invoke("agent:list-bots"),
  ensureDefaultBot: () => ipcRenderer.invoke("agent:ensure-default-bot"),
  createBot: (input) => ipcRenderer.invoke("agent:create-bot", input),
  updateBot: (input) => ipcRenderer.invoke("agent:update-bot", input),
  deleteBot: (botId) => ipcRenderer.invoke("agent:delete-bot", botId),
  sendMessage: (input) => ipcRenderer.invoke("agent:send-message", input),
  listQueue: (botId) => ipcRenderer.invoke("agent:list-queue", botId),
  setQueuePaused: (input) => ipcRenderer.invoke("agent:set-queue-paused", input),
  interrupt: (input) => ipcRenderer.invoke("agent:interrupt", input),
  openBrowser: (url, opts) =>
    ipcRenderer.invoke("browser:open", { url, fresh: !!opts?.fresh }),
  readActivePageText: () => ipcRenderer.invoke("browser:read-active-text"),
  onEvent: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, event: unknown) => listener(event);
    ipcRenderer.on("agent:event", handler);
    return () => ipcRenderer.removeListener("agent:event", handler);
  },
  lessonStatus: () => ipcRenderer.invoke("lesson:status"),
  lessonStart: (input) => ipcRenderer.invoke("lesson:start", input),
  lessonStop: () => ipcRenderer.invoke("lesson:stop"),
  lessonDiscard: (input) => ipcRenderer.invoke("lesson:discard", input),
  lessonMarker: (input) => ipcRenderer.invoke("lesson:marker", input),
  lessonList: () => ipcRenderer.invoke("lesson:list"),
  lessonRefresh: () => ipcRenderer.invoke("lesson:refresh"),
  lessonGetSkill: (input) => ipcRenderer.invoke("lesson:get-skill", input),
  lessonRun: (input) => ipcRenderer.invoke("lesson:run", input),
  lessonCancelRun: () => ipcRenderer.invoke("lesson:cancel-run"),
  onLessonRunProgress: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, progress: LessonRunProgress) =>
      listener(progress);
    ipcRenderer.on("lesson:run-progress", handler);
    return () => ipcRenderer.removeListener("lesson:run-progress", handler);
  },
  watchStatus: () => ipcRenderer.invoke("watch:status"),
  watchStart: () => ipcRenderer.invoke("watch:start"),
  watchPause: () => ipcRenderer.invoke("watch:pause"),
  watchResume: () => ipcRenderer.invoke("watch:resume"),
  watchLearn: () => ipcRenderer.invoke("watch:learn"),
  watchLearned: () => ipcRenderer.invoke("watch:learned"),
  watchDismiss: (input) => ipcRenderer.invoke("watch:dismiss", input),
  watchSave: (input) => ipcRenderer.invoke("watch:save", input),
  watchFrame: (input) => ipcRenderer.invoke("watch:frame", input),
  watchSetPrivateApps: (input) => ipcRenderer.invoke("watch:set-private-apps", input),
  watchDeleteRaw: () => ipcRenderer.invoke("watch:delete-raw"),
  watchDeleteAll: () => ipcRenderer.invoke("watch:delete-all"),
  onWatchChanged: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, status: WatchStatus) => listener(status);
    ipcRenderer.on("watch:changed", handler);
    return () => ipcRenderer.removeListener("watch:changed", handler);
  },
  getPermissions: () => ipcRenderer.invoke("permissions:get"),
  requestPermission: (input) => ipcRenderer.invoke("permissions:request", input),
  revealPermissionApp: (input) => ipcRenderer.invoke("permissions:reveal-app", input),
  showPermissionAppInFinder: () => ipcRenderer.invoke("permissions:show-in-finder"),
  startPermissionAppDrag: () => {
    // Official Electron pattern: async send during dragstart. sendSync blocks the
    // renderer and macOS cancels the file drag before it can leave the window.
    ipcRenderer.send("permissions:start-app-drag");
  },
  crmGetSettings: () => ipcRenderer.invoke("crm:get-settings"),
  crmSetUrl: (url) => ipcRenderer.invoke("crm:set-url", { url }),
  crmForgetRecipe: () => ipcRenderer.invoke("crm:forget-recipe"),
  crmLookup: (input) => ipcRenderer.invoke("crm:lookup", input),
  crmCancel: () => ipcRenderer.invoke("crm:cancel"),
  crmNewContactForm: () => ipcRenderer.invoke("crm:new-contact-form"),
  crmHearName: (input) => ipcRenderer.invoke("crm:hear-name", input),
  crmCreateContact: (input) => ipcRenderer.invoke("crm:create-contact", input),
  crmUpdateRecord: (input) => ipcRenderer.invoke("crm:update-record", input),
  memoryRecordCall: (input) => ipcRenderer.invoke("memory:record-call", input),
  memorySaveOutcome: (input) => ipcRenderer.invoke("memory:save-outcome", input),
  memoryContext: (input) => ipcRenderer.invoke("memory:context", input),
  memoryReveal: (callId) => ipcRenderer.invoke("memory:reveal", { callId: callId ?? null }),
  navStart: (input) => ipcRenderer.invoke("nav:start", input),
  navCancel: (id) => ipcRenderer.invoke("nav:cancel", { id }),
  navApprove: (approvalId, ok) => ipcRenderer.invoke("nav:approve", { approvalId, ok }),
  navResume: (id, done) => ipcRenderer.invoke("nav:resume", { id, done }),
  navSummary: () => ipcRenderer.invoke("nav:summary"),
  onNavEvent: (callback) => {
    const handler = (_event: unknown, payload: unknown) => callback(payload as NavEventPayload);
    ipcRenderer.on("nav:event", handler);
    return () => ipcRenderer.removeListener("nav:event", handler);
  },
  crmReveal: (on) => ipcRenderer.invoke("crm:reveal", { on }),
  onCrmProgress: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, progress: CrmProgress) => listener(progress);
    ipcRenderer.on("crm:progress", handler);
    return () => ipcRenderer.removeListener("crm:progress", handler);
  },
  onCrmStatus: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, status: CrmSettingsView) => listener(status);
    ipcRenderer.on("crm:status", handler);
    return () => ipcRenderer.removeListener("crm:status", handler);
  },
};

contextBridge.exposeInMainWorld("companion", companion);
contextBridge.exposeInMainWorld("voiceeAgent", agent);
