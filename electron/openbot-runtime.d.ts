/**
 * Type-only contract for the OpenBot Apache runtime consumed by voicee-agent.
 * Implementation is bundled from ../openbot-apache via esbuild.
 */
declare module "openbot-apache/runtime" {
  import type { BrowserWindow } from "electron";
  import { EventEmitter } from "node:events";

  export class BotStore {
    constructor(userDataPath: string, homePath: string);
    readonly sharedRoot: string;
    readonly downloadsRoot: string;
    initialize(): Promise<void>;
    list(): Array<{
      id: string;
      name?: string;
      role?: string;
      threadId?: string | null;
      avatarShape?: string;
      avatarColor?: string;
    }>;
    createBot(input?: {
      id?: string;
      name?: string;
      role?: string;
      description?: string;
      model?: string;
      reasoningEffort?: string;
      avatarShape?: string;
      avatarColor?: string;
    }): Promise<{
      id: string;
      name?: string;
      role?: string;
      threadId?: string | null;
      avatarShape?: string;
      avatarColor?: string;
    }>;
  }

  export class MailboxStore {
    constructor(userDataPath: string, sharedRoot: string);
    initialize(): Promise<void>;
  }

  export class BrowserHost {
    constructor(window: BrowserWindow, downloadsRoot: string, statePath: string);
    restore(): Promise<void>;
    open(
      url: string,
      ownerThreadId?: string | null,
      ownerBotId?: string | null,
    ): Promise<{ id: string; title: string; url: string; loading: boolean }>;
    navigate?(url: string): Promise<{ id: string; title: string; url: string; loading: boolean }>;
    closeAllTabs?(): Promise<void>;
    close(tabId: string): Promise<void>;
    listTabs(): Array<{ id: string; title: string; url: string; loading: boolean }>;
    readonly activeTabId: string | null;
    evaluateActive?<T = unknown>(script: string): Promise<T>;
    snapshot(tabId: string): Promise<unknown>;
    act(tabId: string, revision: number, action: unknown): Promise<unknown>;
    screenshot(tabId: string): Promise<string>;
    waitForActiveLoad?(timeoutMs?: number): Promise<void>;
    setVisible(input: {
      visible: boolean;
      bounds?: { x: number; y: number; width: number; height: number };
    }): Promise<void>;
    destroy(): Promise<void>;
  }

  export type AgentEvent = { type: string; [key: string]: unknown };

  export class AgentService extends EventEmitter<{ event: [AgentEvent] }> {
    constructor(
      store: BotStore,
      mailbox: MailboxStore,
      browser: BrowserHost,
      computerUsePrerequisites?: (() => {
        screenRecording: boolean;
        accessibility: boolean;
      }) | null,
      requestTimeoutMs?: number,
      preferredProvider?: "codex" | "claude",
      voiceeBackendURL?: string | null,
    );
    initialize(): Promise<void>;
    stop(): Promise<void>;
    getStatus(): unknown;
    listBots(): Array<{
      id: string;
      name?: string;
      role?: string;
      description?: string;
      threadId?: string | null;
      avatarShape?: string;
      avatarColor?: string;
    }>;
    createBot(input?: {
      id?: string;
      name?: string;
      role?: string;
      description?: string;
      model?: string;
      reasoningEffort?: string;
      avatarShape?: string;
      avatarColor?: string;
    }): Promise<{
      id: string;
      name?: string;
      role?: string;
      description?: string;
      threadId?: string | null;
      avatarShape?: string;
      avatarColor?: string;
    }>;
    updateBot(input: {
      botId: string;
      name?: string;
      role?: string;
      description?: string;
      avatarColor?: string;
      avatarShape?: string;
    }): Promise<{
      id: string;
      name?: string;
      role?: string;
      description?: string;
      threadId?: string | null;
      avatarShape?: string;
      avatarColor?: string;
    }>;
    deleteBot(botId: string): Promise<void>;
    sendMessage(input: { botId: string; text: string }): Promise<unknown>;
    listQueue(botId: string): unknown;
    setQueuePaused(botId: string, paused: boolean): Promise<void>;
    interrupt(botId: string, turnId: string): Promise<void>;
  }

  export const VOICEE_TOOL_NAMESPACE: string;
  export const VOICEE_DYNAMIC_TOOLS: unknown;
  export function createVoiceeToolHandler(backendURL: string): (
    params: unknown,
  ) => Promise<unknown>;
}
