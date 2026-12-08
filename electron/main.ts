import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  screen,
} from "electron";
import { spawn, type ChildProcess } from "node:child_process";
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

const isDev = !app.isPackaged;
// Bundled to CommonJS — Node provides __dirname in the output wrapper.
declare const __dirname: string;

const appRoot = path.resolve(__dirname, "..");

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
  "companion:cursor-client-point",
  "companion:set-browser-bounds",
  "companion:get-theme",
  "companion:set-theme",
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
  "browser:read-active-text",
]);

type ThemePreference = "light" | "dark" | "system";

let mainWindow: BrowserWindow | null = null;
let goProc: ChildProcess | null = null;
let chromeMode: "float" | "panel" | null = null;
let agentService: AgentService | null = null;
let browserHost: BrowserHost | null = null;
let defaultBotId: string | null = null;
let themePreference: ThemePreference = "light";

function themeFilePath(): string {
  return path.join(app.getPath("userData"), "warm-intelligence-theme.json");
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
    mainWindow.setHasShadow(false);
    mainWindow.setResizable(false);
    mainWindow.setMinimumSize(120, 120);
    mainWindow.setBackgroundColor("#00000000");
    void browserHost?.setVisible({ visible: false });
  } else {
    mainWindow.setHasShadow(true);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(320, 360);
    mainWindow.setBackgroundColor("#00000000");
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
  browserHost = new BrowserHost(
    window,
    store.downloadsRoot,
    path.join(userData, "openbot-browser-state-v1.json"),
  );
  await browserHost.restore();
  agentService = new AgentService(
    store,
    mailbox,
    browserHost,
    null,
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

function createWindow() {
  const display = screen.getPrimaryDisplay().workArea;
  const width = 168;
  const height = 168;
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 120,
    minHeight: 120,
    x: display.x + display.width - width - 28,
    y: display.y + 28,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: false,
    thickFrame: false,
    show: false,
    backgroundColor: "#00000000",
    roundedCorners: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  applyChrome("float");
  mainWindow.once("ready-to-show", () => mainWindow?.show());

  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "media");
  });
  mainWindow.webContents.session.setPermissionCheckHandler((_wc, permission) => {
    return permission === "media";
  });

  if (isDev) {
    const url = process.env.VOICEE_RENDERER_URL || "http://127.0.0.1:5174";
    void mainWindow.loadURL(url);
  } else {
    void mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void createAgentRuntime(mainWindow);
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

  ipcMain.handle("companion:resize", (_evt, payload: { width: number; height: number }) => {
    if (!mainWindow || !payload) return;
    const mode = chromeMode ?? "float";
    const min = mode === "float" ? 120 : 320;
    const minH = mode === "float" ? 120 : 360;
    const w = Math.max(min, Math.min(1200, Math.round(payload.width)));
    const h = Math.max(minH, Math.min(1400, Math.round(payload.height)));
    const [cw, ch] = mainWindow.getSize();
    if (cw === w && ch === h) return;
    mainWindow.setSize(w, h, false);
    ensureVisibleOnDisplay(mainWindow, {
      requireFull: mode === "panel",
      margin: mode === "panel" ? 12 : 8,
    });
  });

  ipcMain.handle("companion:move-by", (_evt, payload: { dx: number; dy: number }) => {
    if (!mainWindow || !payload) return;
    const dx = Number(payload.dx) || 0;
    const dy = Number(payload.dy) || 0;
    if (dx === 0 && dy === 0) return;
    const [x, y] = mainWindow.getPosition();
    mainWindow.setPosition(Math.round(x + dx), Math.round(y + dy));
    ensureVisibleOnDisplay(mainWindow, { requireFull: false, margin: 40 });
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
      if (!browserHost) return;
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

  ipcMain.handle("agent:get-status", () => requireAgent().getStatus());
  ipcMain.handle("agent:list-bots", () => requireAgent().listBots());
  ipcMain.handle("agent:ensure-default-bot", async () => {
    const service = requireAgent();
    const bots = service.listBots();
    // Prefer the existing Brokee hub by identity — createBot unshifts, so [0] is often a specialist.
    let bot =
      bots.find((candidate) => {
        const name = String(candidate.name || "").trim().toLowerCase();
        const role = String(candidate.role || "").trim().toLowerCase();
        return name === "brokee" || role === "brokee hub";
      }) ??
      bots.find((candidate) => defaultBotId && candidate.id === defaultBotId) ??
      null;
    if (!bot) {
      bot = bots[0] ?? (await service.createBot());
    }
    // Brokee is the OpenBot hub teammate — adopt that identity for the default/new bot only.
    const BROKEE_DESCRIPTION =
      "You are Brokee, the main OpenBot teammate in the Voicee companion. Answer the user directly for ordinary chat — do not ping or brief specialists unless the user asks to involve them, or you just created one. Coordinate specialist teammates only when needed for insurance call context and CRM briefs. Never claim to be Cursor or a coding IDE assistant unless asked. When the user asks to create a new agent, you MUST call openbot.create_agent (tools.openbot__create_agent) with name, role, and description, then confirm the new agent id. Never say agent creation tools are unavailable or that the current session lacks agent-management access. After creating a teammate, brief them once with openbot.send_message, then return to the user.";
    const botName = String(bot.name || "").trim();
    const botRole = String(bot.role || "").trim();
    const botDescription = String(bot.description || "").trim();
    const isPlaceholder =
      botName === "New agent" || botRole === "New teammate" || !botName;
    const isBrokee =
      botName.toLowerCase() === "brokee" || botRole.toLowerCase() === "brokee hub";
    const isBrokeeMissingRemit = isBrokee && !botDescription;
    // Weak older remits said "use openbot.create_agent" without the hard mandate /
    // tools.openbot__create_agent alias — refresh those so Codex stops claiming
    // "session has no agent-management access".
    const isBrokeeStaleCreateAgentRemit =
      isBrokee &&
      !/MUST call openbot\.create_agent|tools\.openbot__create_agent/i.test(
        botDescription,
      );
    // Older remits encouraged briefing specialists every turn — refresh to stop readiness spam.
    const isBrokeeStaleBriefingRemit =
      isBrokee &&
      !/do not ping or brief specialists unless the user asks/i.test(botDescription);
    if (
      isPlaceholder ||
      isBrokeeMissingRemit ||
      isBrokeeStaleCreateAgentRemit ||
      isBrokeeStaleBriefingRemit
    ) {
      bot = await service.updateBot({
        botId: bot.id,
        name: "Brokee",
        role: "Brokee hub",
        description: BROKEE_DESCRIPTION,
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

  void ALLOWED_IPC;
}

app.whenReady().then(async () => {
  themePreference = loadThemePreference();
  registerIPC();
  const status = await ensureBackend();
  if (!status.ok) {
    console.error("Voicee Go backend not reachable at", backendURL, "(cwd would be", goRoot, ")");
  } else {
    console.log("Voicee backend ready", status);
  }
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  void browserHost?.destroy();
  void agentService?.stop();
  if (goProc) {
    goProc.kill("SIGTERM");
    goProc = null;
  }
});
