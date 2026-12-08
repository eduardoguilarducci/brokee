import { contextBridge, ipcRenderer } from "electron";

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
};

const companion: CompanionAPI = {
  getConfig: () => ipcRenderer.invoke("companion:get-config"),
  backendStatus: () => ipcRenderer.invoke("companion:backend-status"),
  resize: (width, height) => ipcRenderer.invoke("companion:resize", { width, height }),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke("companion:set-always-on-top", enabled),
  openExternal: (url) => ipcRenderer.invoke("companion:open-external", url),
  moveBy: (dx, dy) => ipcRenderer.invoke("companion:move-by", { dx, dy }),
  setChrome: (mode) => ipcRenderer.invoke("companion:set-chrome", mode),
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
};

contextBridge.exposeInMainWorld("companion", companion);
contextBridge.exposeInMainWorld("voiceeAgent", agent);
