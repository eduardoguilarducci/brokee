import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  screen,
} from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import { inspect } from "node:util";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import http from "node:http";
import {
  AgentService,
  BotStore,
  BrowserHost,
  MailboxStore,
} from "openbot-apache/runtime";
import { createClient } from "../src/api/client";
import {
  deleteLessonCloudFirst,
  flushPendingLessonUploads,
  putLessonCloudFirst,
  reconcileLessonsFromCloud,
} from "../src/state/lessonCatalogSync";
import { LessonRecorder, readSpoolFrame, type LessonStopResult } from "./lessonRecorder";
import {
  createFsLessonCache,
  markLessonPending,
  stopResultToPutInput,
} from "./localLessonCache";
import { listLocalLessonSummaries } from "./lessonUpload";
import {
  ensureAmorAppReady,
  openMacPermissionSettings,
  permissionsSnapshot,
  readComputerUsePrerequisites,
  readDesktopPrerequisites,
  requestMacPermission,
  revealAmorAppInFinder,
  startAmorAppDrag,
  type MacPermissionId,
} from "./macPermissions";
import { DesktopHost } from "./desktopControl";
import { CrmNavigator, type CrmLookupInput } from "./crmNavigator";
import { AmorStore } from "./amorStore";
import type { CallCapture, CallOutcome } from "../src/memory/types";
import type { RecordChange } from "../src/crm/recordUpdater";
import type { FillValue } from "../src/crm/newContact";
import { NavigationService, navEngineEnabled } from "./navigationService";
import type { NavigationRequest } from "../src/navigation/types";
import { LessonRunner } from "./lessonRunner";
import { WinDesktop } from "./winDesktop";
import { WorkdayService } from "./workdayService";
import { RunGuard } from "../src/watch/guard";
import { LEARNED_PREFIX, skipEmptyInputs } from "../src/watch/learned";
import { substituteSkillTokens } from "../src/lessons/skillMarkdown";
import {
  applyLlmSettingsPatch,
  DEFAULT_LLM_SETTINGS,
  normalizeStoredSettings,
  resolveEffectiveLlmConfig,
  toLlmSettingsView,
  type LlmSettingsPatch,
  type LlmSettingsStored,
} from "../src/lessons/modelSettings";
import { NATIVE_FLOAT_BG, NATIVE_PANEL_BG } from "../src/design-system/nativeShell";

// Stable product name for Dock / About / TCC hints (dev .app also sets CFBundleName).
app.setName("Amor");

// Amor.app is an Electron binary wrapper for TCC; app.isPackaged is true there even
// while developing against this checkout. Prefer explicit renderer URL / VOICEE_DEV.
const isDev =
  Boolean(process.env.VOICEE_RENDERER_URL) ||
  process.env.VOICEE_DEV === "1" ||
  process.env.NODE_ENV === "development" ||
  !app.isPackaged;
// Bundled to CommonJS — Node provides __dirname in the output wrapper.
declare const __dirname: string;

const appRoot = path.resolve(__dirname, "..");

if (isDev || process.env.VOICEE_REMOTE_DEBUG === "1") {
  app.commandLine.appendSwitch(
    "remote-debugging-port",
    process.env.VOICEE_REMOTE_DEBUG_PORT || "9229",
  );
}

/** Launch Services hides stdout — mirror console into a file for lesson/agent debugging. */
function installDevMainLog(): void {
  if (!isDev) return;
  try {
    const logPath = path.join(appRoot, "dist-electron", "amor-main.log");
    const stream = createWriteStream(logPath, { flags: "a" });
    stream.write(`\n==== Amor main ${new Date().toISOString()} ====\n`);
    const levels = ["log", "info", "warn", "error", "debug"] as const;
    for (const level of levels) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        original(...args);
        try {
          const line = args
            .map((arg) => (typeof arg === "string" ? arg : inspect(arg, { depth: 4 })))
            .join(" ");
          stream.write(`[${new Date().toISOString()}] ${level} ${line}\n`);
        } catch {
          // Ignore log mirror failures.
        }
      };
    }
    console.log("[companion] main log →", logPath);
  } catch (err) {
    console.warn("[companion] could not open main log file", err);
  }
}

installDevMainLog();

/** Load voicee-agent/.env into process.env (shell wins for preexisting keys). */
function loadDotEnv(filePath: string): void {
  if (!existsSync(filePath)) return;
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1);
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv(path.join(appRoot, ".env"));

const ALLOWED_IPC = new Set([
  "companion:resize",
  "companion:set-always-on-top",
  "companion:open-external",
  "companion:get-config",
  "companion:backend-status",
  "companion:move-by",
  "companion:set-chrome",
  "companion:set-shell",
  "companion:cursor-client-point",
  "companion:set-browser-bounds",
  "companion:get-theme",
  "companion:set-theme",
  "companion:get-llm-settings",
  "companion:set-llm-settings",
  "agent:get-status",
  "agent:list-bots",
  "agent:ensure-default-bot",
  "agent:create-bot",
  "agent:update-bot",
  "agent:delete-bot",
  "agent:send-message",
  "agent:list-queue",
  "agent:set-queue-paused",
  "agent:interrupt",
  "browser:open",
  "crm:get-settings",
  "crm:set-url",
  "crm:forget-recipe",
  "crm:lookup",
  "crm:cancel",
  "crm:reveal",
  "crm:new-contact-form",
  "crm:create-contact",
  "crm:hear-name",
  "nav:start",
  "nav:cancel",
  "nav:approve",
  "nav:resume",
  "nav:summary",
  "browser:read-active-text",
  "lesson:status",
  "lesson:start",
  "lesson:stop",
  "lesson:discard",
  "lesson:marker",
  "lesson:list",
  "lesson:refresh",
  "lesson:get-skill",
  "lesson:run",
  "lesson:cancel-run",
  ...WorkdayService.channels,
  "permissions:get",
  "permissions:request",
  "permissions:reveal-app",
  "permissions:show-in-finder",
  "permissions:start-app-drag",
]);

type ThemePreference = "light" | "dark" | "system";

let mainWindow: BrowserWindow | null = null;
/** Dedicated, always-warm view for the broker's web CRM (Goal 1 caller lookup). */
let crmNavigator: CrmNavigator | null = null;
/** Adaptive navigation engine (experimental, AMOR_NAV_ENGINE=1). */
let navigationService: NavigationService | null = null;
let goProc: ChildProcess | null = null;
let chromeMode: "float" | "panel" | null = null;
let agentService: AgentService | null = null;
let browserHost: BrowserHost | null = null;
let defaultBotId: string | null = null;
let themePreference: ThemePreference = "light";
let lessonRecorder: LessonRecorder | null = null;
let lessonRunner: LessonRunner | null = null;
let workday: WorkdayService | null = null;
let desktopHost: DesktopHost | null = null;
let openBotSharedRoot: string | null = null;
let llmSettings: LlmSettingsStored = { ...DEFAULT_LLM_SETTINGS };

function voiceeLessonClient() {
  return createClient(backendURL, { apiToken });
}

function lessonCache() {
  if (!openBotSharedRoot) {
    throw new Error("OpenBot shared root is not ready.");
  }
  return createFsLessonCache(openBotSharedRoot);
}

/** Hub first; kept locally and retried when the hub is out of reach. */
async function saveStoppedLesson(stopped: LessonStopResult) {
  const cache = lessonCache();
  const client = voiceeLessonClient();
  const input = stopResultToPutInput(stopped);
  const frames: Array<{ name: string; bytes: Uint8Array }> = [];
  for (const name of stopped.frameNames) {
    const buf = readSpoolFrame(stopped.spoolDir, name);
    if (!buf) continue;
    const bytes = new Uint8Array(buf.byteLength);
    bytes.set(buf);
    frames.push({ name, bytes });
  }
  try {
    const catalog = await putLessonCloudFirst(
      client,
      cache,
      stopped.lessonId,
      input,
      frames,
    );
    return {
      ok: true as const,
      pending: false,
      catalog,
      lesson: stopped.lesson,
      title: stopped.title,
      lessonId: stopped.lessonId,
    };
  } catch (err) {
    markLessonPending(openBotSharedRoot!, stopped);
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false as const,
      pending: true,
      error: message,
      lesson: stopped.lesson,
      title: stopped.title,
      lessonId: stopped.lessonId,
      spoolDir: stopped.spoolDir,
    };
  }
}

function themeFilePath(): string {
  return path.join(app.getPath("userData"), "warm-intelligence-theme.json");
}

function llmSettingsFilePath(): string {
  return path.join(app.getPath("userData"), "amor-llm-settings.json");
}

function loadLlmSettings(): LlmSettingsStored {
  try {
    const raw = readFileSync(llmSettingsFilePath(), "utf8");
    return normalizeStoredSettings(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_LLM_SETTINGS };
  }
}

function saveLlmSettings(next: LlmSettingsStored): void {
  llmSettings = next;
  try {
    mkdirSync(path.dirname(llmSettingsFilePath()), { recursive: true });
    writeFileSync(llmSettingsFilePath(), JSON.stringify(next, null, 2), "utf8");
  } catch (err) {
    console.warn("[llm] failed to persist settings", err);
  }
}

function loadThemePreference(): ThemePreference {
  try {
    const raw = readFileSync(themeFilePath(), "utf8");
    const parsed = JSON.parse(raw) as { preference?: string };
    if (
      parsed.preference === "light" ||
      parsed.preference === "dark" ||
      parsed.preference === "system"
    ) {
      return parsed.preference;
    }
  } catch {
    /* default light */
  }
  return "light";
}

function saveThemePreference(preference: ThemePreference): void {
  themePreference = preference;
  try {
    mkdirSync(path.dirname(themeFilePath()), { recursive: true });
    writeFileSync(themeFilePath(), JSON.stringify({ preference }, null, 2), "utf8");
  } catch (err) {
    console.warn("[theme] failed to persist preference", err);
  }
}

function broadcastTheme(preference: ThemePreference): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send("companion:theme-changed", preference);
    }
  }
}

const backendURL = process.env.VOICEE_BACKEND_URL || "http://127.0.0.1:8080";
const apiToken = process.env.VOICEE_API_TOKEN || "";
const spawnBackend = process.env.VOICEE_SPAWN_BACKEND !== "0";
const goRoot =
  process.env.VOICEE_GO_ROOT ||
  path.resolve(__dirname, "..", "..", "voicee", "app", "voicee");
const appMode = (process.env.APP_MODE || "live").toLowerCase();
const isLive = appMode === "live";

app.enableSandbox();

function applyChrome(mode: "float" | "panel") {
  if (!mainWindow) return;
  if (chromeMode === mode) return;
  chromeMode = mode;
  if (mode === "float") {
    // Clear shell — rectangular shadow/fill would read as a window around the heart.
    mainWindow.setHasShadow(false);
    mainWindow.setResizable(false);
    mainWindow.setMinimumSize(120, 120);
    mainWindow.setBackgroundColor(NATIVE_FLOAT_BG);
    mainWindow.setClosable(true);
    void browserHost?.setVisible({ visible: false });
  } else {
    mainWindow.setHasShadow(true);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(320, 360);
    mainWindow.setBackgroundColor(NATIVE_PANEL_BG);
  }
}

function ensureVisibleOnDisplay(
  win: BrowserWindow,
  opts: { margin?: number; requireFull?: boolean } = {},
) {
  const margin = opts.margin ?? 8;
  const requireFull = opts.requireFull ?? true;
  const bounds = win.getBounds();
  const center = {
    x: Math.round(bounds.x + bounds.width / 2),
    y: Math.round(bounds.y + bounds.height / 2),
  };
  const display = screen.getDisplayNearestPoint(center);
  const area = display.workArea;
  let { x, y, width, height } = bounds;
  const maxX = area.x + Math.max(margin, area.width - width - margin);
  const maxY = area.y + Math.max(margin, area.height - height - margin);
  const minX = area.x + margin;
  const minY = area.y + margin;
  if (requireFull) {
    x = Math.min(Math.max(x, minX), maxX);
    y = Math.min(Math.max(y, minY), maxY);
  } else {
    const minVisible = Math.min(margin, Math.floor(width / 2), Math.floor(height / 2));
    x = Math.min(Math.max(x, area.x + minVisible - width), area.x + area.width - minVisible);
    y = Math.min(Math.max(y, area.y + minVisible - height), area.y + area.height - minVisible);
  }
  if (x !== bounds.x || y !== bounds.y) {
    win.setPosition(Math.round(x), Math.round(y), false);
  }
}

async function createAgentRuntime(window: BrowserWindow): Promise<void> {
  const userData = app.getPath("userData");
  const store = new BotStore(userData, homedir());
  await store.initialize();
  const mailbox = new MailboxStore(userData, store.sharedRoot);
  await mailbox.initialize();
  openBotSharedRoot = store.sharedRoot;
  browserHost = new BrowserHost(
    window,
    store.downloadsRoot,
    path.join(userData, "openbot-browser-state-v1.json"),
  );
  await browserHost.restore();
  lessonRecorder = new LessonRecorder(store.sharedRoot);
  desktopHost = new DesktopHost(readDesktopPrerequisites);
  lessonRunner = new LessonRunner(browserHost, desktopHost);
  workday = new WorkdayService({
    root: path.join(userData, "workday"),
    lessonsRoot: path.join(store.sharedRoot, "lessons"),
    model: () => resolveEffectiveLlmConfig(llmSettings),
    saveLesson: saveStoppedLesson,
    lessonRecording: () => lessonRecorder?.status().phase === "recording",
    emit: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("watch:changed", status);
    },
  });
  agentService = new AgentService(
    store,
    mailbox,
    browserHost,
    readComputerUsePrerequisites,
    30_000,
    "codex",
    backendURL,
  );
  agentService.on("event", (event) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send("agent:event", event);
  });
  void agentService
    .initialize()
    .then(() => {
      const status = agentService?.getStatus() as
        | { phase?: string; message?: string | null; auth?: { kind?: string } }
        | undefined;
      console.log(
        "[agent] ready",
        status?.phase,
        status?.message || "",
        status?.auth?.kind || "",
      );
    })
    .catch((error) => {
      console.error("AgentService initialize failed:", error);
    });
}

function activeWorkArea() {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
}

/**
 * Center a solid panel on the display under the cursor.
 * Transparent Electron windows with empty/alpha content can composite as “nothing”
 * on recent macOS — keep the shell opaque until the renderer paints.
 */
/** Leave room for System Settings so a file drag can land on the privacy list. */
function parkCompanionForSettingsDrop() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const display = activeWorkArea();
  const width = Math.min(520, Math.max(360, display.width - 520));
  const height = Math.min(760, display.height - 48);
  mainWindow.setAlwaysOnTop(false);
  mainWindow.setBounds({
    x: display.x + 12,
    y: display.y + 24,
    width,
    height,
  });
  mainWindow.show();
}

function bringCompanionToFront(reason = "show") {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const display = activeWorkArea();
  if (chromeMode !== "panel") {
    applyChrome("panel");
  }
  const width = 650;
  const height = Math.min(960, display.height - 48);
  const x = display.x + Math.max(24, Math.round((display.width - width) / 2));
  const y = display.y + Math.max(24, Math.round((display.height - height) / 2));
  mainWindow.setMinimumSize(320, 360);
  mainWindow.setResizable(true);
  mainWindow.setBackgroundColor(NATIVE_PANEL_BG);
  mainWindow.setBounds({ x, y, width, height });
  ensureVisibleOnDisplay(mainWindow, { margin: 12, requireFull: true });
  mainWindow.setAlwaysOnTop(false);
  mainWindow.setAlwaysOnTop(true, "floating");
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setOpacity(1);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.showInactive();
  mainWindow.show();
  mainWindow.moveTop();
  mainWindow.focus();
  if (process.platform === "darwin") {
    app.dock?.show();
    app.focus({ steal: true });
    app.dock?.bounce("informational");
  }
  const after = mainWindow.getBounds();
  console.log(
    `[companion] bringToFront (${reason}) bounds=${after.x},${after.y} ${after.width}x${after.height} visible=${mainWindow.isVisible()}`,
  );
}

function createWindow() {
  const display = activeWorkArea();
  // Frameless + transparent so float chrome can be only the Amor buddy (no native window plate).
  const width = 650;
  const height = Math.min(960, display.height - 48);
  const x = display.x + Math.max(24, Math.round((display.width - width) / 2));
  const y = display.y + Math.max(24, Math.round((display.height - height) / 2));
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 320,
    minHeight: 360,
    x,
    y,
    frame: false,
    title: "Amor",
    transparent: true,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: true,
    thickFrame: false,
    show: true,
    backgroundColor: NATIVE_PANEL_BG,
    roundedCorners: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  applyChrome("panel");
  bringCompanionToFront("create");
  mainWindow.once("ready-to-show", () => bringCompanionToFront("ready-to-show"));
  mainWindow.webContents.on("did-finish-load", () => {
    const current = mainWindow?.webContents.getURL() || "";
    console.log("[companion] did-finish-load", current);
    // Ignore our offline error document for "success" bring-to-front spam.
    if (!current.startsWith("data:")) {
      bringCompanionToFront("did-finish-load");
    }
  });
  mainWindow.webContents.on("console-message", (_e, level, message, line, sourceId) => {
    const tag = level >= 2 ? "error" : level === 1 ? "warn" : "log";
    console.log(`[renderer:${tag}] ${message} (${sourceId}:${line})`);
  });
  mainWindow.webContents.on("render-process-gone", (_e, details) => {
    console.error("[companion] render-process-gone", details);
  });

  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "media");
  });
  mainWindow.webContents.session.setPermissionCheckHandler((_wc, permission) => {
    return permission === "media";
  });

  if (isDev && process.env.VOICEE_OPEN_DEVTOOLS === "1") {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }

  void loadRenderer(mainWindow);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void createAgentRuntime(mainWindow);

  const win = mainWindow;
  crmNavigator = new CrmNavigator(
    win,
    path.join(app.getPath("userData"), "amor-crm-settings.json"),
    (channel, payload) => {
      if (!win.isDestroyed()) win.webContents.send(channel, payload);
    },
  );
  crmNavigator.useModel(() => resolveEffectiveLlmConfig(llmSettings));
  if (navEngineEnabled()) {
    const crm = crmNavigator;
    navigationService = new NavigationService({
      file: path.join(app.getPath("userData"), "amor-nav-workflows.json"),
      llm: () => resolveEffectiveLlmConfig(llmSettings),
      handlers: { find_customer: crm.findCustomerHandler() },
      emit: (channel, payload) => {
        if (!win.isDestroyed()) win.webContents.send(channel, payload);
      },
    });
    crm.useEngine(navigationService);
    console.log("[nav] adaptive navigation engine on (AMOR_NAV_ENGINE)");
  }
  // Load the CRM in the background shortly after launch, so the first call's
  // lookup doesn't wait for the CRM to boot.
  setTimeout(() => void crmNavigator?.warm(), 1500);
  win.on("closed", () => {
    crmNavigator?.destroy();
    crmNavigator = null;
  });
}

function waitForHttpOk(url: string, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 500) {
          resolve(true);
          return;
        }
        if (Date.now() - started > timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(tick, 250);
      });
      req.on("error", () => {
        if (Date.now() - started > timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(tick, 250);
      });
    };
    tick();
  });
}

function rendererOfflineHtml(url: string): string {
  const safe = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Amor</title>
  <style>
    html, body { margin: 0; height: 100%; background: ${NATIVE_PANEL_BG}; color: CanvasText;
      font: 15px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    main { padding: 28px 32px; max-width: 36rem; }
    h1 { font-size: 22px; margin: 0 0 12px; }
    code { background: color-mix(in srgb, CanvasText 8%, transparent); padding: 2px 6px; border-radius: 6px; }
    ol { padding-left: 1.25rem; }
  </style>
</head>
<body>
  <main>
    <h1>Amor UI did not load</h1>
    <p>The Electron shell is up, but the Vite renderer at <code>${safe}</code> is not reachable.</p>
    <ol>
      <li>Stop this window.</li>
      <li>From the project folder run <code>npm run dev</code> (starts Vite + Amor together).</li>
      <li>Do not open <code>Amor.app</code> alone from Finder — it has no UI server.</li>
    </ol>
  </main>
</body>
</html>`;
}

async function loadRenderer(win: BrowserWindow): Promise<void> {
  if (!isDev) {
    await win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
    return;
  }
  const url = process.env.VOICEE_RENDERER_URL || "http://127.0.0.1:5174";
  console.log("[companion] waiting for renderer", url);
  const ready = await waitForHttpOk(url, 45_000);
  if (!ready) {
    console.error("[companion] renderer not reachable:", url);
    await win.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(rendererOfflineHtml(url))}`,
    );
    bringCompanionToFront("renderer-offline");
    return;
  }
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await win.loadURL(url);
      console.log("[companion] renderer loaded", url);
      return;
    } catch (err) {
      console.warn(`[companion] load attempt ${attempt} failed`, err);
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  await win.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(rendererOfflineHtml(url))}`,
  );
  bringCompanionToFront("renderer-load-failed");
}

function waitForHealth(url: string, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const req = http.get(`${url}/healthz`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          resolve(true);
          return;
        }
        if (Date.now() - started > timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(tick, 250);
      });
      req.on("error", () => {
        if (Date.now() - started > timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(tick, 250);
      });
    };
    tick();
  });
}

function goSpawnEnv(): NodeJS.ProcessEnv {
  // Pass voicee-agent/.env values explicitly so Go does not fall back to mock
  // and does not depend on the intact tree's own .env file.
  const env: NodeJS.ProcessEnv = { ...process.env };
  env.HTTP_ADDR = process.env.HTTP_ADDR || ":8080";
  if (isLive) {
    env.APP_MODE = "live";
    env.TELEPHONY_ADAPTER = process.env.TELEPHONY_ADAPTER || "sip";
    env.AUDIO_ADAPTER = process.env.AUDIO_ADAPTER || "portaudio";
    env.TRANSCRIPTION_ADAPTER = process.env.TRANSCRIPTION_ADAPTER || "deepgram";
    const portaudio =
      process.env.PORTAUDIO_PREFIX || "/opt/homebrew/opt/portaudio";
    env.CGO_ENABLED = "1";
    env.CGO_CFLAGS = process.env.CGO_CFLAGS || `-I${portaudio}/include`;
    env.CGO_LDFLAGS = process.env.CGO_LDFLAGS || `-L${portaudio}/lib`;
  } else {
    env.APP_MODE = "mock";
    env.TELEPHONY_ADAPTER = "mock";
    env.AUDIO_ADAPTER = "mock";
    env.TRANSCRIPTION_ADAPTER = "mock";
  }
  return env;
}

async function ensureBackend(): Promise<{ ok: boolean; spawned: boolean; url: string }> {
  const already = await waitForHealth(backendURL, 800);
  if (already) return { ok: true, spawned: false, url: backendURL };
  if (!spawnBackend) return { ok: false, spawned: false, url: backendURL };

  const env = goSpawnEnv();
  const liveBin = path.join(goRoot, "bin", "server-live");
  const child =
    isLive && existsSync(liveBin)
      ? spawn(liveBin, [], {
          cwd: goRoot,
          env,
          stdio: ["ignore", "pipe", "pipe"],
        })
      : isLive
        ? spawn("go", ["run", "-tags", "portaudio", "./cmd/server"], {
            cwd: goRoot,
            env,
            stdio: ["ignore", "pipe", "pipe"],
          })
        : spawn("go", ["run", "./cmd/server"], {
            cwd: goRoot,
            env,
            stdio: ["ignore", "pipe", "pipe"],
          });

  goProc = child;
  child.stdout?.on("data", (buf) => console.log(`[go] ${String(buf).trim()}`));
  child.stderr?.on("data", (buf) => console.error(`[go] ${String(buf).trim()}`));
  child.on("exit", (code) => {
    console.log(`[go] exited ${code}`);
    goProc = null;
  });
  console.log(`[go] spawning ${isLive ? "LIVE Twilio SIP" : "mock"} from`, goRoot);
  const ok = await waitForHealth(backendURL, 60000);
  return { ok, spawned: true, url: backendURL };
}

function requireAgent(): AgentService {
  if (!agentService) throw new Error("Agent runtime is not ready.");
  return agentService;
}

function registerIPC() {
  ipcMain.handle("companion:get-config", async () => ({
    backendURL,
    apiToken,
    mode: appMode,
    simulated: !isLive,
    agentRuntime: "openbot",
    fullAccessWarning: true,
  }));

  ipcMain.handle("companion:backend-status", async () => {
    const ok = await waitForHealth(backendURL, 600);
    return { ok, url: backendURL, spawned: !!goProc };
  });

  function applyShellSize(
    mode: "float" | "panel",
    width: number,
    height: number,
    opts: { collapsing?: boolean } = {},
  ) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const min = mode === "float" ? 120 : 320;
    const minH = mode === "float" ? 120 : 360;
    // Up to 1500: the call shell plus the Navigator beside it.
    const w = Math.max(min, Math.min(1500, Math.round(width)));
    const h = Math.max(minH, Math.min(1400, Math.round(height)));
    const bounds = mainWindow.getBounds();
    if (bounds.width === w && bounds.height === h && !opts.collapsing) return;

    if (mode === "float" && (opts.collapsing || bounds.width > w + 48 || bounds.height > h + 48)) {
      // Pin the buddy to the panel's top-right instead of shrinking toward top-left.
      const x = Math.round(bounds.x + bounds.width - w - 12);
      const y = Math.round(bounds.y + 12);
      mainWindow.setBounds({ x, y, width: w, height: h }, false);
    } else if (bounds.width !== w || bounds.height !== h) {
      mainWindow.setSize(w, h, false);
    }

    ensureVisibleOnDisplay(mainWindow, {
      requireFull: mode === "panel",
      margin: mode === "panel" ? 12 : 8,
    });
  }

  ipcMain.handle("companion:resize", (_evt, payload: { width: number; height: number }) => {
    if (!mainWindow || !payload) return;
    const mode = chromeMode ?? "float";
    applyShellSize(mode, payload.width, payload.height);
  });

  // Coalesce a burst of drag packets into one setPosition (send, not invoke).
  const pendingMove = { dx: 0, dy: 0, scheduled: false };
  ipcMain.on("companion:move-by", (_evt, payload: { dx?: number; dy?: number }) => {
    if (!mainWindow || mainWindow.isDestroyed() || !payload) return;
    pendingMove.dx += Number(payload.dx) || 0;
    pendingMove.dy += Number(payload.dy) || 0;
    if (pendingMove.scheduled) return;
    pendingMove.scheduled = true;
    setImmediate(() => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        pendingMove.dx = 0;
        pendingMove.dy = 0;
        pendingMove.scheduled = false;
        return;
      }
      const dx = pendingMove.dx;
      const dy = pendingMove.dy;
      pendingMove.dx = 0;
      pendingMove.dy = 0;
      pendingMove.scheduled = false;
      if (dx === 0 && dy === 0) return;
      const [x, y] = mainWindow.getPosition();
      mainWindow.setPosition(Math.round(x + dx), Math.round(y + dy), false);
    });
  });

  ipcMain.handle("companion:set-chrome", (_evt, mode: "float" | "panel") => {
    if (mode !== "float" && mode !== "panel") return;
    if (chromeMode === mode) return;
    applyChrome(mode);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mode === "panel") {
      ensureVisibleOnDisplay(mainWindow, { requireFull: true, margin: 12 });
    } else {
      // Keep the float buddy on-screen and above other windows after collapse.
      ensureVisibleOnDisplay(mainWindow, { requireFull: false, margin: 8 });
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.moveTop();
    }
  });

  ipcMain.handle(
    "companion:set-shell",
    (
      _evt,
      payload: { mode: "float" | "panel"; width: number; height: number },
    ) => {
      if (!mainWindow || mainWindow.isDestroyed() || !payload) return;
      if (payload.mode !== "float" && payload.mode !== "panel") return;
      const collapsing = chromeMode === "panel" && payload.mode === "float";
      const expanding = chromeMode === "float" && payload.mode === "panel";
      applyChrome(payload.mode);
      applyShellSize(payload.mode, payload.width, payload.height, { collapsing });
      if (payload.mode === "float") {
        if (!mainWindow.isVisible()) mainWindow.show();
        mainWindow.moveTop();
      } else if (expanding) {
        ensureVisibleOnDisplay(mainWindow, { requireFull: true, margin: 12 });
      }
    },
  );

  ipcMain.handle("companion:set-always-on-top", (_evt, enabled: boolean) => {
    mainWindow?.setAlwaysOnTop(!!enabled);
  });

  ipcMain.handle("companion:cursor-client-point", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const cursor = screen.getCursorScreenPoint();
    const bounds = mainWindow.getContentBounds();
    return { x: cursor.x - bounds.x, y: cursor.y - bounds.y };
  });

  ipcMain.handle("companion:open-external", async (_evt, url: string) => {
    if (typeof url !== "string") return;
    if (
      !url.startsWith("http://127.0.0.1") &&
      !url.startsWith("http://localhost") &&
      !url.startsWith("https://")
    ) {
      return;
    }
    await shell.openExternal(url);
  });

  /** Skip no-op / near-no-op overlay IPC — rebinding WebContentsView blinks during nav. */
  let lastBrowserOverlay: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;
  const OVERLAY_TOLERANCE_PX = 2;
  ipcMain.handle(
    "companion:set-browser-bounds",
    async (
      _evt,
      bounds: { x: number; y: number; width: number; height: number } | null,
    ) => {
      crmNavigator?.setSlotBounds(
        bounds
          ? {
              x: Math.max(0, Math.floor(bounds.x)),
              y: Math.max(0, Math.floor(bounds.y)),
              width: Math.max(1, Math.floor(bounds.width)),
              height: Math.max(1, Math.floor(bounds.height)),
            }
          : null,
      );
      if (!browserHost) return;
      if (crmNavigator?.isRevealed() && bounds) {
        // The CRM view covers the slot; keep the agent browser out of the way.
        if (lastBrowserOverlay !== null) {
          lastBrowserOverlay = null;
          await browserHost.setVisible({ visible: false });
        }
        return;
      }
      if (!bounds) {
        if (lastBrowserOverlay === null) return;
        lastBrowserOverlay = null;
        await browserHost.setVisible({ visible: false });
        return;
      }
      const next = {
        x: Math.max(0, Math.floor(bounds.x)),
        y: Math.max(0, Math.floor(bounds.y)),
        width: Math.max(1, Math.floor(bounds.width)),
        height: Math.max(1, Math.floor(bounds.height)),
      };
      if (
        lastBrowserOverlay &&
        Math.abs(lastBrowserOverlay.x - next.x) <= OVERLAY_TOLERANCE_PX &&
        Math.abs(lastBrowserOverlay.y - next.y) <= OVERLAY_TOLERANCE_PX &&
        Math.abs(lastBrowserOverlay.width - next.width) <= OVERLAY_TOLERANCE_PX &&
        Math.abs(lastBrowserOverlay.height - next.height) <= OVERLAY_TOLERANCE_PX
      ) {
        return;
      }
      lastBrowserOverlay = next;
      await browserHost.setVisible({
        visible: true,
        bounds: next,
      });
    },
  );

  ipcMain.handle("companion:get-theme", () => themePreference);

  ipcMain.handle("companion:set-theme", (_evt, preference: ThemePreference) => {
    if (preference !== "light" && preference !== "dark" && preference !== "system") {
      return themePreference;
    }
    saveThemePreference(preference);
    broadcastTheme(preference);
    return themePreference;
  });

  ipcMain.handle("companion:get-llm-settings", () => toLlmSettingsView(llmSettings));

  ipcMain.handle("companion:set-llm-settings", (_evt, patch: LlmSettingsPatch) => {
    const next = applyLlmSettingsPatch(llmSettings, patch || {});
    saveLlmSettings(next);
    return toLlmSettingsView(llmSettings);
  });

  ipcMain.handle("agent:get-status", () => requireAgent().getStatus());
  ipcMain.handle("agent:list-bots", () => requireAgent().listBots());
  ipcMain.handle("agent:ensure-default-bot", async () => {
    const service = requireAgent();
    const bots = service.listBots();
    // Prefer the existing Amor hub by identity — createBot unshifts, so [0] is often a specialist.
    let bot =
      bots.find((candidate) => {
        const name = String(candidate.name || "").trim().toLowerCase();
        const role = String(candidate.role || "").trim().toLowerCase();
        return (
          name === "amor" ||
          name === "brokee" ||
          role === "amor hub" ||
          role === "brokee hub"
        );
      }) ??
      bots.find((candidate) => defaultBotId && candidate.id === defaultBotId) ??
      null;
    if (!bot) {
      bot = bots[0] ?? (await service.createBot());
    }
    // Amor is the OpenBot hub teammate — adopt that identity for the default/new bot only.
    const AMOR_DESCRIPTION =
      "You are Amor, the main OpenBot teammate in the Voicee companion. Answer the user directly for ordinary chat — do not ping or brief specialists unless the user asks to involve them, or you just created one. Coordinate specialist teammates only when needed for insurance call context and CRM briefs. Never claim to be Cursor or a coding IDE assistant unless asked. When the user asks to create a new agent, you MUST call openbot.create_agent (tools.openbot__create_agent) with name, role, and description, then confirm the new agent id. Never say agent creation tools are unavailable or that the current session lacks agent-management access. After creating a teammate, brief them once with openbot.send_message, then return to the user.";
    const botName = String(bot.name || "").trim();
    const botRole = String(bot.role || "").trim();
    const botDescription = String(bot.description || "").trim();
    const isPlaceholder =
      botName === "New agent" || botRole === "New teammate" || !botName;
    const isAmor =
      botName.toLowerCase() === "amor" ||
      botName.toLowerCase() === "brokee" ||
      botRole.toLowerCase() === "amor hub" ||
      botRole.toLowerCase() === "brokee hub";
    const isAmorMissingRemit = isAmor && !botDescription;
    // Weak older remits said "use openbot.create_agent" without the hard mandate /
    // tools.openbot__create_agent alias — refresh those so Codex stops claiming
    // "session has no agent-management access".
    const isAmorStaleCreateAgentRemit =
      isAmor &&
      !/MUST call openbot\.create_agent|tools\.openbot__create_agent/i.test(
        botDescription,
      );
    // Older remits encouraged briefing specialists every turn — refresh to stop readiness spam.
    const isAmorStaleBriefingRemit =
      isAmor &&
      !/do not ping or brief specialists unless the user asks/i.test(botDescription);
    if (
      isPlaceholder ||
      isAmorMissingRemit ||
      isAmorStaleCreateAgentRemit ||
      isAmorStaleBriefingRemit
    ) {
      bot = await service.updateBot({
        botId: bot.id,
        name: "Amor",
        role: "Amor hub",
        description: AMOR_DESCRIPTION,
      });
    }
    defaultBotId = bot.id;
    return bot;
  });
  ipcMain.handle(
    "agent:create-bot",
    async (
      _evt,
      input?: {
        id?: string;
        name?: string;
        role?: string;
        description?: string;
        model?: string;
        reasoningEffort?: string;
        avatarColor?: string;
        avatarShape?: string;
      },
    ) => {
      const bot = await requireAgent().createBot(input ?? {});
      if (!defaultBotId) defaultBotId = bot.id;
      return bot;
    },
  );
  ipcMain.handle(
    "agent:update-bot",
    async (
      _evt,
      input: {
        botId: string;
        name?: string;
        role?: string;
        description?: string;
        avatarColor?: string;
        avatarShape?: string;
      },
    ) => {
      if (!input || typeof input.botId !== "string" || !input.botId.trim()) {
        throw new Error("botId is required.");
      }
      return requireAgent().updateBot(input);
    },
  );
  ipcMain.handle("agent:delete-bot", async (_evt, botId: string) => {
    if (typeof botId !== "string" || !botId.trim()) {
      throw new Error("botId is required.");
    }
    await requireAgent().deleteBot(botId);
    if (defaultBotId === botId) defaultBotId = null;
  });
  ipcMain.handle(
    "agent:send-message",
    async (_evt, input: { botId: string; text: string }) => {
      const service = requireAgent();
      const botId = input.botId || defaultBotId;
      if (!botId) throw new Error("No agent bot is available.");
      if (typeof input.text !== "string" || !input.text.trim()) {
        throw new Error("text is required.");
      }
      // OpenBot interrupt() pauses the mailbox permanently until resumed.
      // Hub sends must always unpause or deliveries sit in "queued" forever.
      await service.setQueuePaused(botId, false);
      return service.sendMessage({ botId, text: input.text });
    },
  );
  ipcMain.handle("agent:list-queue", (_evt, botId: string) =>
    requireAgent().listQueue(botId),
  );
  ipcMain.handle(
    "agent:set-queue-paused",
    async (_evt, input: { botId: string; paused: boolean }) => {
      const service = requireAgent();
      const botId = input.botId || defaultBotId;
      if (!botId) throw new Error("No agent bot is available.");
      await service.setQueuePaused(botId, !!input.paused);
    },
  );
  ipcMain.handle(
    "agent:interrupt",
    async (_evt, input: { botId: string; turnId: string }) => {
      // Intentionally does NOT call Voicee hangup — telephony stays independent.
      // Interrupt pauses the queue in OpenBot; the next send-message unpauses it.
      await requireAgent().interrupt(input.botId, input.turnId);
    },
  );
  ipcMain.handle(
    "browser:open",
    async (_evt, input: { url: string; fresh?: boolean }) => {
      if (!browserHost) throw new Error("Browser host is not ready.");
      // Agent browsing takes the slot back from the CRM view.
      if (crmNavigator?.isRevealed()) {
        crmNavigator.reveal(false);
        await showAgentBrowserInSlot();
      }
      const url = String(input?.url || "");
      const fresh = !!input?.fresh;
      // New call / explicit fresh: wipe prior tabs so the form starts from scratch.
      if (fresh && typeof browserHost.closeAllTabs === "function") {
        await browserHost.closeAllTabs();
        return browserHost.open(url);
      }
      // Same-call stage updates: navigate in place to avoid overlay blink.
      if (typeof browserHost.navigate === "function") {
        const tabs =
          typeof browserHost.listTabs === "function" ? browserHost.listTabs() : [];
        if (tabs.length > 0) return browserHost.navigate(url);
      }
      return browserHost.open(url);
    },
  );

  /** Give the browser slot back to the agent browser (after the CRM view hides). */
  async function showAgentBrowserInSlot(): Promise<void> {
    const slot = crmNavigator?.slotBounds() ?? null;
    if (!browserHost || !slot) {
      lastBrowserOverlay = null;
      return;
    }
    lastBrowserOverlay = slot;
    await browserHost.setVisible({ visible: true, bounds: slot });
  }

  // ——— CRM (Goal 1: find the caller in the broker's web CRM) ———
  const requireCrm = () => {
    if (!crmNavigator) throw new Error("CRM view is not ready.");
    return crmNavigator;
  };
  ipcMain.handle("crm:get-settings", () => requireCrm().getSettings());
  ipcMain.handle("crm:set-url", (_evt, input: { url: string }) => requireCrm().setUrl(String(input?.url || "")));
  ipcMain.handle("crm:forget-recipe", () => requireCrm().forgetRecipe());
  ipcMain.handle("crm:lookup", (_evt, input: CrmLookupInput) =>
    requireCrm().lookup({
      lookupId: String(input?.lookupId || Date.now()),
      phone: input?.phone ? String(input.phone) : null,
      firstName: input?.firstName ? String(input.firstName) : null,
      lastName: input?.lastName ? String(input.lastName) : null,
      email: input?.email ? String(input.email) : null,
      openRecord: input?.openRecord !== false,
      skipPhone: input?.skipPhone === true,
    }),
  );
  ipcMain.handle("crm:cancel", () => requireCrm().cancel());
  ipcMain.handle("crm:new-contact-form", () => requireCrm().readNewContactForm());
  ipcMain.handle("crm:hear-name", (_evt, input: { turns?: unknown }) => {
    const turns = Array.isArray(input?.turns)
      ? input.turns
          .slice(-40)
          .filter((t): t is { direction?: unknown; text?: unknown } => Boolean(t) && typeof t === "object")
          .map((t) => ({
            direction: String(t.direction || "RX").slice(0, 8),
            text: String(t.text || "").slice(0, 500),
          }))
          .filter((t) => t.text.trim().length > 0)
      : [];
    return requireCrm().hearName(turns);
  });
  ipcMain.handle("crm:create-contact", (_evt, input: { values?: unknown; name?: unknown }) => {
    const values = Array.isArray(input?.values)
      ? input.values
          .filter((v): v is { selector: string; value: string; kind: string } => Boolean(v) && typeof v.selector === "string" && typeof v.value === "string")
          .slice(0, 60)
          .map((v) => ({ selector: v.selector.slice(0, 300), value: v.value.slice(0, 500), kind: String(v.kind || "text") as FillValue["kind"] }))
      : [];
    if (values.length === 0) throw new Error("Nothing to save.");
    return requireCrm().createContact({ values, name: String(input?.name || "").slice(0, 120) });
  });

  // Save the call back into an existing record (only after the broker pressed Save in Amor).
  ipcMain.handle("crm:update-record", (_evt, input: { recordUrl?: unknown; name?: unknown; changes?: unknown; note?: unknown; task?: unknown }) => {
    const recordUrl = String(input?.recordUrl || "");
    if (!/^https?:\/\//i.test(recordUrl)) throw new Error("No CRM record to save to.");
    const changes: RecordChange[] = Array.isArray(input?.changes)
      ? input.changes
          .filter((c): c is RecordChange => Boolean(c) && typeof c.label === "string" && typeof c.value === "string" && typeof c.slot === "string")
          .slice(0, 20)
          .map((c) => ({ slot: c.slot, label: c.label.slice(0, 80), value: c.value.slice(0, 300) }))
      : [];
    const rawTask = input?.task as { title?: unknown; due?: unknown } | null | undefined;
    const task =
      rawTask && typeof rawTask.title === "string" && rawTask.title.trim()
        ? { title: rawTask.title.slice(0, 200), due: typeof rawTask.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawTask.due) ? rawTask.due : null }
        : null;
    const note = typeof input?.note === "string" && input.note.trim() ? input.note.slice(0, 4000) : null;
    return requireCrm().updateRecord({ recordUrl, name: String(input?.name || "").slice(0, 120), changes, note, task });
  });

  // ——— Amor's memory: the local data folder (calls, customers, quotes) ———
  const memoryRoot = process.env.AMOR_DATA_DIR?.trim() || path.join(app.getPath("userData"), "data");
  const amorStore = new AmorStore(memoryRoot);
  console.log(`[memory] data folder: ${memoryRoot}`);
  ipcMain.handle("memory:record-call", (_evt, input: CallCapture) => {
    if (!input || typeof input.callId !== "string" || !input.callId) throw new Error("No call to record.");
    return amorStore.recordCall(input);
  });
  ipcMain.handle("memory:save-outcome", (_evt, input: CallOutcome) => {
    if (!input || typeof input.callId !== "string" || !input.callId) throw new Error("No call to save.");
    return amorStore.saveOutcome(input);
  });
  ipcMain.handle("memory:context", (_evt, input: { crmRecordUrl?: unknown; phone?: unknown; name?: unknown }) =>
    amorStore.customerContext({
      crmRecordUrl: typeof input?.crmRecordUrl === "string" ? input.crmRecordUrl : null,
      phone: typeof input?.phone === "string" ? input.phone : null,
      name: typeof input?.name === "string" ? input.name : null,
    }),
  );
  ipcMain.handle("memory:reveal", async (_evt, input: { callId?: unknown }) => {
    const dir = (typeof input?.callId === "string" && amorStore.findCallDir(input.callId)) || memoryRoot;
    mkdirSync(dir, { recursive: true });
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
    return { path: dir };
  });

  // ——— Adaptive navigation engine (experimental, behind AMOR_NAV_ENGINE) ———
  const navHandles = new Map<string, ReturnType<NavigationService["start"]>>();
  const requireNav = () => {
    if (!navigationService) throw new Error("The navigation engine is off. Start Amor with AMOR_NAV_ENGINE=1.");
    return navigationService;
  };
  const NAV_OBJECTIVES = new Set<NavigationRequest["objective"]>(["fill_form", "create_customer", "update_contact", "read_record"]);
  ipcMain.handle("nav:start", (_evt, input: { objective: string; inputs: Record<string, string>; url?: string }) => {
    const nav = requireNav();
    const objective = String(input?.objective) as NavigationRequest["objective"];
    if (!NAV_OBJECTIVES.has(objective)) throw new Error(`Unsupported objective: ${objective}`);
    const inputs = Object.fromEntries(
      Object.entries(input?.inputs ?? {})
        .filter(([k, v]) => /^[a-z_]{2,40}$/.test(k) && typeof v === "string")
        .map(([k, v]) => [k, String(v).slice(0, 500)]),
    );
    const crm = requireCrm();
    const url = input?.url ? String(input.url) : crm.getSettings().currentUrl || crm.getSettings().url;
    // Requests from the window never arrive pre-approved: saving asks the broker (nav:approve).
    const h = nav.start({ source: "navigator", objective, inputs, target: { url }, preApproved: false }, crm.navDriver());
    navHandles.set(h.id, h);
    void h.outcome.finally(() => navHandles.delete(h.id));
    return { id: h.id };
  });
  ipcMain.handle("nav:cancel", (_evt, input: { id: string }) => {
    navHandles.get(String(input?.id))?.cancel("stopped by the broker");
    return true;
  });
  ipcMain.handle("nav:approve", (_evt, input: { approvalId: string; ok: boolean }) => requireNav().engine.approve(String(input?.approvalId), Boolean(input?.ok)));
  ipcMain.handle("nav:resume", (_evt, input: { id: string; done: boolean }) => requireNav().engine.resumeFromHuman(String(input?.id), Boolean(input?.done)));
  ipcMain.handle("nav:summary", () => (navigationService ? navigationService.summary() : { enabled: false }));
  ipcMain.handle("crm:reveal", async (_evt, input: { on: boolean }) => {
    const on = Boolean(input?.on);
    requireCrm().reveal(on);
    if (!on) await showAgentBrowserInSlot();
    else if (browserHost && lastBrowserOverlay !== null) {
      lastBrowserOverlay = null;
      await browserHost.setVisible({ visible: false });
    }
    return requireCrm().getSettings();
  });

  ipcMain.handle("browser:read-active-text", async () => {
    if (!browserHost) throw new Error("Browser host is not ready.");
    if (typeof browserHost.evaluateActive !== "function") {
      return { text: "" };
    }
    const text = await browserHost.evaluateActive<string>(`
      (document.body && (document.body.innerText || document.body.textContent) || "").slice(0, 12000)
    `);
    return { text: typeof text === "string" ? text : "" };
  });

  ipcMain.handle("lesson:status", () => {
    return (
      lessonRecorder?.status() ?? {
        phase: "idle",
        lessonId: null,
        title: "",
        startedAt: null,
        eventCount: 0,
        elapsedMs: 0,
      }
    );
  });

  ipcMain.handle("lesson:start", async (_evt, input?: { title?: string }) => {
    if (!lessonRecorder) throw new Error("Lesson recorder is not ready.");
    // Both listen through the same input hook, so the workday recording steps aside.
    workday?.hold("lesson");
    try {
      return await lessonRecorder.start(input);
    } catch (err) {
      workday?.release("lesson");
      throw err;
    }
  });

  ipcMain.handle("lesson:marker", async (_evt, input?: { note?: string }) => {
    if (!lessonRecorder) throw new Error("Lesson recorder is not ready.");
    await lessonRecorder.addMarker(input?.note || "this value changes");
    return lessonRecorder.status();
  });

  ipcMain.handle("lesson:stop", async () => {
    if (!lessonRecorder) throw new Error("Lesson recorder is not ready.");
    try {
      const stopped = await lessonRecorder.stop();
      const saved = await saveStoppedLesson(stopped);
      if (saved.ok) lessonRecorder.resetIdle();
      return saved;
    } finally {
      workday?.release("lesson");
    }
  });

  ipcMain.handle("lesson:discard", async (_evt, input?: { lessonId?: string }) => {
    const id = input?.lessonId || lessonRecorder?.status().lessonId;
    if (lessonRecorder) {
      lessonRecorder.discardLocal();
    }
    workday?.release("lesson");
    if (id && openBotSharedRoot) {
      const cache = createFsLessonCache(openBotSharedRoot);
      try {
        await deleteLessonCloudFirst(voiceeLessonClient(), cache, id);
      } catch {
        await cache.deleteCached(id);
      }
    }
    return { ok: true };
  });

  function mergeLessonCatalog(
    primary: ReturnType<typeof listLocalLessonSummaries>,
    fallback: ReturnType<typeof listLocalLessonSummaries>,
  ) {
    const byId = new Map(fallback.map((row) => [row.id, row]));
    for (const row of primary) byId.set(row.id, row);
    return [...byId.values()];
  }

  ipcMain.handle("lesson:list", async () => {
    if (!openBotSharedRoot) {
      return { lessons: [], source: "cache" as const };
    }
    const cache = createFsLessonCache(openBotSharedRoot);
    const local = listLocalLessonSummaries(openBotSharedRoot);
    const client = voiceeLessonClient();
    try {
      await flushPendingLessonUploads(client, cache);
      const lessons = await reconcileLessonsFromCloud(client, cache);
      return {
        lessons: mergeLessonCatalog(lessons, local),
        source: "hub" as const,
      };
    } catch {
      return {
        lessons: local,
        source: "cache" as const,
      };
    }
  });

  ipcMain.handle("lesson:refresh", async () => {
    if (!openBotSharedRoot) {
      return { lessons: [], source: "cache" as const };
    }
    const cache = createFsLessonCache(openBotSharedRoot);
    const local = listLocalLessonSummaries(openBotSharedRoot);
    const client = voiceeLessonClient();
    try {
      await flushPendingLessonUploads(client, cache);
      const lessons = await reconcileLessonsFromCloud(client, cache);
      return {
        lessons: mergeLessonCatalog(lessons, local),
        source: "hub" as const,
      };
    } catch (err) {
      return {
        lessons: local,
        source: "cache" as const,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle("lesson:get-skill", async (_evt, input?: { lessonId?: string }) => {
    const lessonId = input?.lessonId?.trim();
    if (!lessonId) throw new Error("lessonId is required.");
    if (openBotSharedRoot) {
      const skillMdPath = path.join(openBotSharedRoot, "lessons", lessonId, "skill.md");
      if (existsSync(skillMdPath)) {
        return {
          lessonId,
          skillMarkdown: readFileSync(skillMdPath, "utf8"),
          source: "cache" as const,
        };
      }
    }
    const bundle = await voiceeLessonClient().getLesson(lessonId);
    if (!bundle.skillMarkdown) {
      throw new Error("This lesson has no skill yet. Record and stop a lesson first.");
    }
    return {
      lessonId,
      skillMarkdown: bundle.skillMarkdown,
      source: "hub" as const,
    };
  });

  ipcMain.handle("lesson:run", async (_evt, input?: { lessonId?: string; values?: Record<string, string> }) => {
    const lessonId = input?.lessonId?.trim();
    if (!lessonId) throw new Error("lessonId is required.");
    if (!lessonRunner) throw new Error("Lesson runner is not ready.");
    const config = resolveEffectiveLlmConfig(llmSettings);
    if (!config) {
      throw new Error(
        "Configure a model in Settings (API key + model id) before running a lesson.",
      );
    }
    const prep = readDesktopPrerequisites();
    if (!prep.screenRecording || !prep.accessibility) {
      throw new Error(
        "Grant Screen Recording and Accessibility to Amor.app before running a lesson.",
      );
    }

    let skillMarkdown = "";
    if (openBotSharedRoot) {
      const skillMdPath = path.join(openBotSharedRoot, "lessons", lessonId, "skill.md");
      if (existsSync(skillMdPath)) {
        skillMarkdown = readFileSync(skillMdPath, "utf8");
      }
    }
    if (!skillMarkdown.trim()) {
      const bundle = await voiceeLessonClient().getLesson(lessonId);
      skillMarkdown = bundle.skillMarkdown || "";
    }
    if (!skillMarkdown.trim()) {
      throw new Error("This lesson has no skill yet. Stop a recording to generate one.");
    }

    const values = Object.fromEntries(
      Object.entries(input?.values ?? {}).filter(([, v]) => typeof v === "string" && v.trim()),
    );
    const allowEnter = /Press Enter/.test(skillMarkdown);
    skillMarkdown = substituteSkillTokens(skillMarkdown, values);
    const learned = lessonId.startsWith(LEARNED_PREFIX);
    if (learned) skillMarkdown = skipEmptyInputs(skillMarkdown);
    const missing = [...new Set([...skillMarkdown.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)].map((m) => m[1]!))];
    if (learned && missing.length) {
      throw new Error(`Fill in ${missing.map((m) => m.replace(/_/g, " ")).join(", ")} before running this workflow.`);
    }

    // Amor's own clicks are not the person's work.
    workday?.hold("run");
    try {
      return await lessonRunner.run({
        lessonId,
        skillMarkdown,
        config,
        guard: learned ? new RunGuard(allowEnter) : undefined,
        onProgress: (progress) => {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          mainWindow.webContents.send("lesson:run-progress", progress);
        },
      });
    } finally {
      workday?.release("run");
    }
  });

  WorkdayService.registerIpc(ipcMain, () => workday);

  ipcMain.handle("lesson:cancel-run", async () => {
    lessonRunner?.cancel();
    return { ok: true };
  });

  ipcMain.handle("permissions:get", async () => {
    void ensureAmorAppReady(appRoot).catch((err) => {
      console.warn("[permissions] prepare Amor.app failed", err);
    });
    return permissionsSnapshot();
  });

  ipcMain.handle("permissions:request", async (_evt, input?: { permission?: MacPermissionId }) => {
    const permission = input?.permission;
    if (permission !== "screen-recording" && permission !== "accessibility") {
      throw new Error("Unknown permission.");
    }
    parkCompanionForSettingsDrop();
    return requestMacPermission(permission, appRoot);
  });

  // Opens System Settings only (no Finder) — kept under reveal-app for API stability.
  ipcMain.handle(
    "permissions:reveal-app",
    async (_evt, input?: { permission?: MacPermissionId }) => {
      const permission =
        input?.permission === "accessibility" ? "accessibility" : "screen-recording";
      return openMacPermissionSettings(appRoot, permission);
    },
  );

  ipcMain.handle("permissions:show-in-finder", async () => revealAmorAppInFinder(appRoot));

  // Async on purpose. Do not move the window in this handler.
  ipcMain.on("permissions:start-app-drag", (event) => {
    let started = false;
    try {
      started = startAmorAppDrag(event.sender);
    } catch (err) {
      console.error("[permissions] start-app-drag failed", err);
    }
    if (!started) {
      console.warn("[permissions] drag did not start — preparing Amor.app for the next try");
      void ensureAmorAppReady(appRoot).catch((err) => {
        console.error("[permissions] prepare Amor.app failed", err);
      });
    } else {
      console.log("[permissions] dragging Amor.app");
    }
  });

  void ALLOWED_IPC;
}

app.whenReady().then(async () => {
  themePreference = loadThemePreference();
  llmSettings = loadLlmSettings();
  registerIPC();
  const status = await ensureBackend();
  if (!status.ok) {
    console.error("Voicee Go backend not reachable at", backendURL, "(cwd would be", goRoot, ")");
  } else {
    console.log("Voicee backend ready", status);
  }
  if (process.platform === "darwin") {
    app.dock?.show();
  }
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      return;
    }
    // Dock click / Cmd-tab back — float is easy to lose; always re-pin + focus.
    bringCompanionToFront("activate");
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  workday?.shutdown();
  if (process.platform === "win32") WinDesktop.shared().stop();
  crmNavigator?.destroy();
  void browserHost?.destroy();
  void agentService?.stop();
  if (goProc) {
    goProc.kill("SIGTERM");
    goProc = null;
  }
});
