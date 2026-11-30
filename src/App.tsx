import { Eye, EyeOff, Volume2, VolumeX, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  latestAssistantText,
  type OpenBotAgentEvent,
  type OpenBotBrowserTab,
  type OpenBotConversationSnapshot,
} from "./agent/openbotBridge";
import { parseVoiceeShortcut } from "./agent/voiceeShortcuts";
import {
  BrowserProgress,
  CallView,
  CustomerProfile,
  InsightsSnapshot,
  PlatformEvent,
  Quote,
  QuoteCompare,
  VoiceeClient,
  connectEvents,
  createClient,
} from "./api/client";
import { attachCallMedia } from "./media/webrtcSession";
import { BrowserHostSlot } from "./components/BrowserHostSlot";
import { CallWorkspace } from "./components/CallWorkspace";
import { CompanionAvatar, moodFromAgent } from "./components/CompanionAvatar";
import { Composer } from "./components/Composer";
import { LiveTranscript, type TranscriptLine } from "./components/LiveTranscript";
import { RichMessage } from "./components/RichMessage";
import {
  ActivityChip,
  ActivityStack,
  Badge,
  IconButton,
  StatusIndicator,
  ThemeToggle,
} from "./components/ui";
import { useFloatDrag } from "./hooks/useFloatDrag";
import { useSpeechRecognition } from "./hooks/useSpeechRecognition";
import {
  AgentUIState,
  BrowserUIState,
  PresentationState,
  TabId,
  TranscriptionUIState,
  nextPresentation,
  windowSizeFor,
} from "./machines/presentation";
import {
  applyTheme,
  cycleThemePreference,
  initTheme,
  syncThemeWithMain,
  type ThemePreference,
} from "./theme/theme";

type ChatTurn = {
  key: string;
  role: "user" | "agent" | "system";
  text: string;
};

function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function speak(text: string) {
  if (!text || typeof window === "undefined" || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {
    // TTS is best-effort in mock POC
  }
}

export function App() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => initTheme());
  const [backendURL, setBackendURL] = useState("http://127.0.0.1:8080");
  const [apiToken, setApiToken] = useState("");
  const [mediaStatus, setMediaStatus] = useState<string | null>(null);
  const [audioAdapter, setAudioAdapter] = useState<string>("");
  const [backendOK, setBackendOK] = useState<boolean | null>(null);
  const [wsOK, setWsOK] = useState(false);
  const [presentation, setPresentation] = useState<PresentationState>("idle");
  const [listening, setListening] = useState(false);
  const [call, setCall] = useState<CallView | null>(null);
  const [terminalCall, setTerminalCall] = useState<CallView | null>(null);
  const [tab, setTab] = useState<TabId>("conversation");
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [chat, setChat] = useState<ChatTurn[]>([
    {
      key: "welcome",
      role: "system",
      text: "Dial / Call Alice / mute / hangup → Voicee direto. Browser e NL → OpenBot. Cancel agent ≠ hangup.",
    },
  ]);
  const [agentState, setAgentState] = useState<AgentUIState>("idle");
  const [agentReply, setAgentReply] = useState("Ready — dial a number, Call Alice, or ask OpenBot.");
  const [command, setCommand] = useState("");
  const [browser, setBrowser] = useState<BrowserUIState>("idle");
  const [browserProgress, setBrowserProgress] = useState<BrowserProgress | null>(null);
  const [txState, setTxState] = useState<TranscriptionUIState>("off");
  const [insights, setInsights] = useState<InsightsSnapshot | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [compare, setCompare] = useState<QuoteCompare | null>(null);
  const [ptt, setPtt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(true);
  /** Idle starts as floating avatar only; click opens the companion panel. */
  const [panelOpen, setPanelOpen] = useState(false);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [profileGen, setProfileGen] = useState(0);
  const [botId, setBotId] = useState<string | null>(null);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [browserTabs, setBrowserTabs] = useState<OpenBotBrowserTab[]>([]);
  /** Agent may browse in the background; user opts in to see the live view. */
  const [browserReveal, setBrowserReveal] = useState(false);
  const [fullAccessWarning, setFullAccessWarning] = useState(true);
  const [consentDismissed, setConsentDismissed] = useState(false);

  const client = useMemo(
    () => createClient(backendURL, { apiToken: apiToken || undefined }),
    [backendURL, apiToken],
  );
  const callStartRef = useRef<number | null>(null);
  const answeredAtRef = useRef<number | null>(null);
  const partialsRef = useRef<Record<string, string>>({});
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const profileReqRef = useRef(0);
  const lastAssistantRef = useRef<string>("");
  const mediaStopRef = useRef<null | (() => void)>(null);
  const mediaCallIdRef = useRef<string | null>(null);

  useEffect(() => {
    applyTheme(themePreference);
    void syncThemeWithMain(themePreference);
  }, [themePreference]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (themePreference === "system") applyTheme("system");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [themePreference]);

  useEffect(() => {
    const companion = window.companion;
    if (!companion?.onThemeChanged) return;
    return companion.onThemeChanged((preference) => {
      setThemePreference(preference);
      applyTheme(preference);
    });
  }, []);

  useEffect(() => {
    void window.companion?.getTheme?.().then((preference) => {
      if (preference === "light" || preference === "dark" || preference === "system") {
        setThemePreference(preference);
        applyTheme(preference);
      }
    });
  }, []);

  const cycleTheme = useCallback(() => {
    setThemePreference((prev) => cycleThemePreference(prev));
  }, []);

  const pushChat = useCallback((role: ChatTurn["role"], text: string) => {
    setChat((prev) => [...prev, { key: `${role}-${Date.now()}-${prev.length}`, role, text }]);
  }, []);

  const finishLocal = useCallback(
    (reply: string) => {
      setAgentReply(reply);
      setAgentState("idle");
      pushChat("agent", reply);
      if (speakReplies) speak(reply);
      setBusy(false);
      setListening(false);
    },
    [pushChat, speakReplies],
  );

  const runVoiceeShortcut = useCallback(
    async (text: string): Promise<boolean> => {
      const shortcut = parseVoiceeShortcut(text);
      if (!shortcut) return false;

      switch (shortcut.kind) {
        case "dial": {
          let to = shortcut.to;
          if (shortcut.source === "contact") {
            const res = await client.searchContacts(to);
            const hit = res.contacts?.[0];
            if (!hit?.phone) {
              throw new Error(`No contact matched “${to}”.`);
            }
            to = hit.phone;
            const named = hit.name ? `${hit.name} (${to})` : to;
            const started = await client.dial(to, { enableTranscription: true });
            setCall(started);
            setTerminalCall(null);
            callStartRef.current = Date.parse(started.createdAt) || Date.now();
            finishLocal(`Calling ${named}…`);
            return true;
          }
          const started = await client.dial(to, { enableTranscription: true });
          setCall(started);
          setTerminalCall(null);
          callStartRef.current = Date.parse(started.createdAt) || Date.now();
          finishLocal(`Calling ${to}…`);
          return true;
        }
        case "mute": {
          const active = call ?? (await client.activeCall());
          if (!active) throw new Error("No active call to mute.");
          await client.mute(active.id);
          setCall((prev) => (prev ? { ...prev, muted: true } : { ...active, muted: true }));
          finishLocal("Muted.");
          return true;
        }
        case "unmute": {
          const active = call ?? (await client.activeCall());
          if (!active) throw new Error("No active call to unmute.");
          await client.unmute(active.id);
          setCall((prev) => (prev ? { ...prev, muted: false } : { ...active, muted: false }));
          finishLocal("Unmuted.");
          return true;
        }
        case "hangup": {
          const active = call ?? (await client.activeCall());
          if (!active) throw new Error("No active call to hang up.");
          await client.hangup(active.id);
          finishLocal("Call ended.");
          return true;
        }
        case "status": {
          const active = await client.activeCall();
          if (!active) {
            finishLocal("No active call.");
            return true;
          }
          finishLocal(
            `Active call ${active.destination || active.id} · ${active.state}` +
              (active.muted ? " · muted" : ""),
          );
          return true;
        }
        default: {
          const _exhaustive: never = shortcut;
          return _exhaustive;
        }
      }
    },
    [call, client, finishLocal],
  );

  const runCommand = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || busy) return;
      setBusy(true);
      setError(null);
      setListening(true);
      setCommand("");
      pushChat("user", text);
      setAgentState("thinking");
      try {
        // 1) Deterministic telephony → Voicee REST (no Codex required).
        if (await runVoiceeShortcut(text)) {
          await syncActive(client);
          return;
        }

        // 2) Everything else → OpenBot (browser, multi-step NL, etc.).
        const agent = window.voiceeAgent;
        if (!agent) {
          throw new Error("OpenBot agent bridge unavailable (run inside Electron).");
        }
        let id = botId;
        if (!id) {
          const bot = (await agent.ensureDefaultBot()) as { id: string };
          id = bot.id;
          setBotId(id);
        }
        await agent.sendMessage({ botId: id, text });
        // Replies arrive via agent:event. Interrupt never hangs up.
        await syncActive(client);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        setAgentState("error");
        pushChat("system", `Error: ${msg}`);
        setBusy(false);
        setListening(false);
      }
    },
    [busy, botId, client, pushChat, runVoiceeShortcut],
  );

  const interruptAgent = useCallback(async () => {
    if (!botId || !activeTurnId || !window.voiceeAgent) return;
    try {
      // Cancel agent turn only — does NOT call Voicee hangup.
      await window.voiceeAgent.interrupt({ botId, turnId: activeTurnId });
      setAgentState("idle");
      setBusy(false);
      setListening(false);
      pushChat("system", "Agent turn cancelled (call left untouched).");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [activeTurnId, botId, pushChat]);

  const onSpeechFinal = useCallback(
    (transcript: string) => {
      setCommand(transcript);
      void runCommand(transcript);
    },
    [runCommand],
  );

  const speech = useSpeechRecognition({
    onFinal: onSpeechFinal,
    onInterim: (t) => setCommand(t),
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await window.companion.getConfig();
        if (!cancelled) {
          setBackendURL(cfg.backendURL);
          setApiToken(cfg.apiToken || "");
          setFullAccessWarning(cfg.fullAccessWarning !== false);
        }
        const status = await window.companion.backendStatus();
        if (!cancelled) setBackendOK(!!status.ok);
        if (window.voiceeAgent && !cancelled) {
          const bot = (await window.voiceeAgent.ensureDefaultBot()) as { id: string };
          if (!cancelled) setBotId(bot.id);
        }
      } catch {
        // browser preview without preload
        try {
          await client.health();
          if (!cancelled) setBackendOK(true);
        } catch {
          if (!cancelled) setBackendOK(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    if (!window.voiceeAgent?.onEvent) return;
    const unsub = window.voiceeAgent.onEvent((raw) => {
      const evt = raw as OpenBotAgentEvent;
      switch (evt.type) {
        case "turn-started": {
          setActiveTurnId(typeof evt.turnId === "string" ? evt.turnId : null);
          setAgentState("thinking");
          setBusy(true);
          break;
        }
        case "turn-completed": {
          setActiveTurnId(null);
          setAgentState("idle");
          setBusy(false);
          setListening(false);
          break;
        }
        case "conversation": {
          const snapshot = evt.snapshot as OpenBotConversationSnapshot | undefined;
          if (!snapshot) break;
          if (snapshot.activeTurnId) setActiveTurnId(snapshot.activeTurnId);
          const reply = latestAssistantText(snapshot);
          if (reply && reply !== lastAssistantRef.current) {
            lastAssistantRef.current = reply;
            setAgentReply(reply);
            pushChat("agent", reply);
            if (speakReplies) speak(reply);
          }
          break;
        }
        case "conversation-delta": {
          setAgentState("speaking");
          break;
        }
        case "browser-changed": {
          const tabs = (evt.tabs as OpenBotBrowserTab[]) || [];
          setBrowserTabs(tabs);
          const loading = tabs.some((t) => t.loading);
          if (tabs.length === 0) {
            setBrowser("idle");
            setBrowserProgress(null);
            setBrowserReveal(false);
          } else {
            setBrowser(loading ? "navigating" : "reading");
            const active =
              tabs.find((t) => t.id === evt.activeTabId) || tabs[tabs.length - 1];
            setBrowserProgress({
              actionId: active?.id || "browser",
              phase: loading ? "navigating" : "reading",
              message: active?.title || active?.url || "Browser open",
              percent: loading ? 40 : 100,
              url: active?.url,
              title: active?.title,
            });
            // Do not force browser_overlay — browsing stays hidden until reveal.
          }
          break;
        }
        case "error": {
          const msg = String(evt.message || "Agent error");
          setError(msg);
          setAgentState("error");
          setBusy(false);
          setListening(false);
          pushChat("system", msg);
          break;
        }
        default:
          break;
      }
    });
    return unsub;
  }, [pushChat, speakReplies]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (
      presentation === "call" ||
      presentation === "browser_overlay" ||
      presentation === "post_call"
    ) {
      setPanelOpen(true);
    }
  }, [presentation]);

  useEffect(() => {
    const float = (presentation === "idle" || presentation === "listening") && !panelOpen;
    const size = windowSizeFor(presentation, { panelOpen });
    let cancelled = false;
    (async () => {
      // Chrome mode then resize — main process clamps into the current display
      // after grow, so opening near a screen edge stays fully visible.
      await window.companion?.setChrome?.(float ? "float" : "panel");
      if (cancelled) return;
      await window.companion?.resize?.(size.width, size.height);
    })();
    return () => {
      cancelled = true;
    };
  }, [presentation, panelOpen]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat, presentation]);

  useEffect(() => {
    const voiceListening = speech.state === "listening";
    setListening(voiceListening || busy);
  }, [speech.state, busy]);

  const callActive = !!(call && !["TERMINATED", "FAILED"].includes(call.state));
  const browserHostActive = browserTabs.length > 0;
  const browserVisible = browserHostActive && browserReveal;

  useEffect(() => {
    if (!browserVisible) {
      void window.companion?.setBrowserOverlayBounds?.(null);
    }
  }, [browserVisible]);

  useEffect(() => {
    const callTerminal = !callActive && !!terminalCall;
    setPresentation((current) =>
      nextPresentation({
        current,
        callActive,
        callTerminal,
        listening,
        browserVisible,
        dismissPostCall: false,
      }),
    );
  }, [call, terminalCall, listening, callActive, browserVisible]);

  // Telephone audio owns the mic — stop companion voice commands.
  useEffect(() => {
    if (callActive && speech.state === "listening") {
      speech.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callActive]);

  useEffect(() => {
    if (!callActive || !call) {
      if (!terminalCall) setProfile(null);
      return;
    }
    const phone =
      (call.direction || "OUTBOUND") === "INBOUND"
        ? call.callerId || call.destination
        : call.destination || call.callerId;
    if (!phone) return;
    const reqId = ++profileReqRef.current;
    setProfile({
      phoneNumber: phone,
      loadState: "loading",
      relationshipStatus: "unknown",
      currency: "USD",
    });
    void client
      .getProfile({
        phone,
        excludeCallId: call.id,
        direction: call.direction || "OUTBOUND",
      })
      .then((p) => {
        if (profileReqRef.current !== reqId) return; // stale
        setProfile(p);
        setProfileGen((g) => g + 1);
      })
      .catch(() => {
        if (profileReqRef.current !== reqId) return;
        setProfile({
          phoneNumber: phone,
          loadState: "unavailable",
          relationshipStatus: "unknown",
          currency: "USD",
        });
      });
  }, [callActive, call?.id, call?.destination, call?.callerId, call?.direction, client, terminalCall]);

  useEffect(() => {
    const unsub = connectEvents(
      backendURL,
      (evt) => handleEvent(evt, client),
      setWsOK,
      apiToken || undefined,
    );
    void syncActive(client);
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendURL, client, apiToken]);

  useEffect(() => {
    void client
      .config()
      .then((cfg) => {
        const adapter = typeof cfg.audioAdapter === "string" ? cfg.audioAdapter : "";
        setAudioAdapter(adapter);
      })
      .catch(() => setAudioAdapter(""));
  }, [client]);

  // Attach WebRTC media only when the hub uses AUDIO_ADAPTER=webrtc.
  useEffect(() => {
    const id = call?.id;
    const terminal = !call || ["TERMINATED", "FAILED", "TERMINATING"].includes(call.state);
    if (!id || terminal || audioAdapter !== "webrtc") {
      mediaStopRef.current?.();
      mediaStopRef.current = null;
      mediaCallIdRef.current = null;
      setMediaStatus(null);
      return;
    }
    if (mediaCallIdRef.current === id && mediaStopRef.current) {
      return;
    }
    let cancelled = false;
    mediaCallIdRef.current = id;
    mediaStopRef.current?.();
    mediaStopRef.current = null;
    void (async () => {
      try {
        const stop = await attachCallMedia({
          backendURL,
          callId: id,
          apiToken: apiToken || undefined,
          onStatus: (s) => {
            if (!cancelled) setMediaStatus(s);
          },
          onError: (err) => {
            if (!cancelled) setError(`Media: ${err.message}`);
          },
        });
        if (cancelled) {
          stop();
          return;
        }
        mediaStopRef.current = stop;
      } catch (err) {
        if (!cancelled) {
          setMediaStatus(null);
          setError(err instanceof Error ? `Media attach failed: ${err.message}` : String(err));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [call?.id, call?.state, backendURL, apiToken, audioAdapter]);

  async function syncActive(c: VoiceeClient) {
    try {
      const active = await c.activeCall();
      if (active) {
        setCall(active);
        setTerminalCall(null);
        callStartRef.current = Date.parse(active.createdAt) || Date.now();
        if (active.state === "ESTABLISHED" && !answeredAtRef.current) {
          answeredAtRef.current = Date.now();
        }
        setPtt(!!active.pttActive);
        setLines(
          (active.transcripts || [])
            .filter((t) => t.final)
            .map((t, i) => ({
              key: `sync-${i}`,
              direction: t.direction,
              text: t.text,
              final: true,
              simulated: t.simulated,
              startMs: t.startMs,
              language: t.language,
            })),
        );
        setTxState(active.transcription ? "streaming" : "off");
      } else {
        setCall(null);
      }
      setBackendOK(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBackendOK(false);
    }
  }

  function handleEvent(evt: PlatformEvent, c: VoiceeClient) {
    switch (evt.type) {
      case "call.created":
      case "call.state.changed": {
        setCall((prev) => {
          const state = String(evt.data?.state || prev?.state || "CREATED");
          const next: CallView = {
            id: evt.callId || prev?.id || "",
            destination: String(evt.data?.destination || prev?.destination || ""),
            callerId: String(evt.data?.callerId || prev?.callerId || ""),
            direction: String(evt.data?.direction || prev?.direction || "OUTBOUND"),
            state,
            muted: prev?.muted ?? false,
            transcription: prev?.transcription ?? true,
            createdAt: prev?.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          if (!callStartRef.current) callStartRef.current = Date.now();
          if (state === "ESTABLISHED" && !answeredAtRef.current) {
            answeredAtRef.current = Date.now();
          }
          return next;
        });
        setTerminalCall(null);
        break;
      }
      case "call.terminated":
      case "call.failed": {
        setCall((prev) => {
          if (!prev) return prev;
          const ended: CallView = {
            ...prev,
            state: String(evt.data?.state || (evt.type === "call.failed" ? "FAILED" : "TERMINATED")),
            failReason: evt.data?.reason ? String(evt.data.reason) : prev.failReason,
            endedAt: new Date().toISOString(),
          };
          setTerminalCall(ended);
          return null;
        });
        setPtt(false);
        setBrowser("idle");
        setTxState("finalizing");
        if (evt.callId) {
          void c.insights(evt.callId).then((res) => {
            if (res.ready && res.insights) setInsights(res.insights);
          });
        }
        break;
      }
      case "call.mute.changed":
        setCall((prev) => (prev ? { ...prev, muted: !!evt.data?.muted } : prev));
        break;
      case "ptt.changed":
        setPtt(!!evt.data?.active);
        break;
      case "transcription.partial": {
        const direction = String(evt.data?.direction || "TX");
        const text = String(evt.data?.text || "");
        partialsRef.current[direction] = text;
        setTxState("streaming");
        setLines((prev) => {
          const without = prev.filter((l) => !(l.direction === direction && !l.final));
          return [
            ...without,
            {
              key: `partial-${direction}`,
              direction,
              text,
              final: false,
              simulated: !!evt.data?.simulated,
              startMs: evt.data?.startMs != null ? Number(evt.data.startMs) : undefined,
              language: evt.data?.language ? String(evt.data.language) : undefined,
            },
          ];
        });
        break;
      }
      case "transcription.final": {
        const direction = String(evt.data?.direction || "TX");
        const text = String(evt.data?.text || "");
        delete partialsRef.current[direction];
        setLines((prev) => {
          const without = prev.filter((l) => !(l.direction === direction && !l.final));
          return [
            ...without,
            {
              key: `final-${evt.sequence}-${direction}`,
              direction,
              text,
              final: true,
              simulated: !!evt.data?.simulated,
              startMs: evt.data?.startMs != null ? Number(evt.data.startMs) : undefined,
              language: evt.data?.language ? String(evt.data.language) : undefined,
            },
          ];
        });
        break;
      }
      case "transcription.error":
        setTxState("error");
        break;
      case "transcription.started":
        setTxState("streaming");
        break;
      case "transcription.stopped":
        setTxState("finalizing");
        break;
      case "transcription.reconnecting":
        setTxState("error");
        break;
      case "transcription.gap":
        // Keep streaming state; gap is non-fatal backpressure.
        setTxState("streaming");
        break;
      case "insights.ready":
        setInsights({
          callId: evt.callId || "",
          summary: String(evt.data?.summary || ""),
          topics: (evt.data?.topics as string[]) || [],
          actionItems: (evt.data?.actionItems as string[]) || [],
          sentiment: String(evt.data?.sentiment || "neutral"),
          finalCount: Number(evt.data?.finalCount || 0),
          simulated: true,
        });
        break;
      case "quotes.ready": {
        if (Array.isArray(evt.data?.quotes)) setQuotes(evt.data?.quotes as Quote[]);
        if (evt.data?.compare) setCompare(evt.data.compare as QuoteCompare);
        break;
      }
      case "browser.progress":
      case "browser.completed":
      case "browser.error": {
        const progress: BrowserProgress = {
          actionId: String(evt.data?.actionId || ""),
          phase: String(evt.data?.phase || "idle"),
          message: String(evt.data?.message || ""),
          percent: Number(evt.data?.percent || 0),
          url: evt.data?.url ? String(evt.data.url) : undefined,
          title: evt.data?.title ? String(evt.data.title) : undefined,
          error: evt.data?.error ? String(evt.data.error) : undefined,
        };
        setBrowserProgress(progress);
        if (evt.type === "browser.error") setBrowser("error");
        else if (progress.phase === "completed") setBrowser("completed");
        else if (progress.phase === "reading") setBrowser("reading");
        else setBrowser("navigating");
        break;
      }
      case "agent.state.changed":
        setAgentState((evt.data?.state as AgentUIState) || "idle");
        break;
      case "agent.message":
        setAgentReply(String(evt.data?.text || ""));
        break;
      default:
        break;
    }
  }

  async function toggleMute() {
    if (!call) return;
    setBusy(true);
    try {
      if (call.muted) await client.unmute(call.id);
      else await client.mute(call.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function hangup() {
    if (!call) return;
    setBusy(true);
    try {
      await client.hangup(call.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function togglePTT(start: boolean) {
    if (!call) return;
    try {
      if (start) await client.pttStart(call.id);
      else await client.pttEnd(call.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function dismissPostCall() {
    setTerminalCall(null);
    setPresentation("idle");
    setLines([]);
    setInsights(null);
    setQuotes([]);
    setCompare(null);
    setBrowser("idle");
    setBrowserProgress(null);
    setBrowserReveal(false);
    setTxState("off");
    callStartRef.current = null;
    answeredAtRef.current = null;
    setProfile(null);
    setPanelOpen(false);
  }

  const openPanel = useCallback(() => {
    setPanelOpen(true);
  }, []);

  function collapseToAvatar() {
    if (callActive) return;
    setBrowserReveal(false);
    if (presentation === "post_call") {
      dismissPostCall();
      return;
    }
    setPanelOpen(false);
    speech.stop();
  }

  function toggleBrowserReveal() {
    if (!browserHostActive) return;
    setBrowserReveal((v) => !v);
    setPanelOpen(true);
  }

  const floatDrag = useFloatDrag(openPanel);

  function toggleVoice() {
    if (callActive) return;
    if (speech.state === "listening") speech.stop();
    else speech.start();
  }

  void tick;
  void profileGen;
  const durationLabel = (() => {
    if (!call) return "0:00";
    const start = answeredAtRef.current || callStartRef.current;
    if (!start || call.state !== "ESTABLISHED") {
      if (answeredAtRef.current) return formatDuration(Date.now() - answeredAtRef.current);
      return "0:00";
    }
    return formatDuration(Date.now() - start);
  })();

  const presentationLabel =
    presentation === "listening"
      ? "Listening"
      : presentation === "call"
        ? "On call"
        : presentation === "browser_overlay"
          ? "Browser"
          : presentation === "post_call"
            ? "Post-call"
            : "Idle";

  const composer = (
    <Composer
      value={command}
      onChange={setCommand}
      onSubmit={(text) => void runCommand(text)}
      busy={busy}
      voiceListening={speech.state === "listening"}
      voiceSupported={speech.supported}
      onVoiceToggle={toggleVoice}
      voiceDisabled={callActive}
      voiceDisabledReason="Voice commands are unavailable during an active call."
      autoFocus={panelOpen && (presentation === "idle" || presentation === "listening")}
      showChips={presentation === "idle" || presentation === "listening" || !call}
      showDial={presentation === "idle" || presentation === "listening" || !call}
      placeholder={
        callActive
          ? "Type an AI command — messaging unavailable"
          : "Or type a command — Call Alice, quotes, open CRM…"
      }
    />
  );

  const avatarMood = moodFromAgent({
    listening: speech.state === "listening" || presentation === "listening",
    busy,
    agentState,
  });
  const idleSurface = presentation === "idle" || presentation === "listening";
  const floatOnly = idleSurface && !panelOpen;

  if (floatOnly) {
    return (
      <div className="shell shell-float">
        <div
          className="float-hit"
          role="button"
          tabIndex={0}
          aria-label="Companion avatar. Drag to move, click to open."
          title="Drag to move · Click to open"
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openPanel();
            }
          }}
          {...floatDrag}
        >
          <CompanionAvatar mood={avatarMood} size="lg" />
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      <div className={`card state-${presentation}`}>
        <div className="topbar drag">
          <button
            type="button"
            className="avatar-home no-drag"
            title={callActive ? "On a call — hang up to shrink to face" : "Voltar ao face idle"}
            aria-label="Voltar ao face idle"
            disabled={callActive}
            onClick={collapseToAvatar}
          >
            <CompanionAvatar mood={avatarMood} size="sm" />
            <span className="avatar-home-hint">face</span>
          </button>
          <div className="titles">
            <div className="brand">voicee-agent</div>
            <div className="sub">
              {presentationLabel}
              {" · "}
              agent {agentState}
              {activeTurnId ? " · turn live" : ""}
              {browserHostActive && !browserReveal ? " · browser hidden" : ""}
            </div>
            <ActivityStack>
              {callActive ? <ActivityChip kind="calling" label="Call" /> : null}
              {browserHostActive ? <ActivityChip kind="browser" label="Browser" /> : null}
              {speech.state === "listening" || presentation === "listening" ? (
                <ActivityChip kind="listening" label="Listening" />
              ) : null}
              {busy || agentState === "thinking" || agentState === "tool_calling" ? (
                <ActivityChip kind="thinking" label="Working" />
              ) : null}
            </ActivityStack>
          </div>
          <Badge tone={backendOK === false ? "danger" : "success"}>
            {backendOK === false ? "DOWN" : "LIVE"}
          </Badge>
          {audioAdapter === "webrtc" && mediaStatus ? (
            <Badge tone={mediaStatus === "connected" ? "success" : "info"}>
              MEDIA {mediaStatus}
            </Badge>
          ) : null}
          <div className="spacer" />
          <ThemeToggle preference={themePreference} onCycle={cycleTheme} />
          {browserHostActive ? (
            <IconButton
              label={browserReveal ? "Hide agent browser" : "Show agent browser"}
              className="browser-toggle"
              active={browserReveal}
              aria-pressed={browserReveal}
              onClick={toggleBrowserReveal}
            >
              {browserReveal ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
            </IconButton>
          ) : null}
          {activeTurnId ? (
            <IconButton
              label="Cancel agent turn (does not hang up)"
              onClick={() => void interruptAgent()}
            >
              <X aria-hidden />
            </IconButton>
          ) : null}
          <IconButton
            label={speakReplies ? "Mute companion voice" : "Speak replies"}
            active={speakReplies}
            onClick={() => setSpeakReplies((v) => !v)}
          >
            {speakReplies ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
          </IconButton>
          <button
            type="button"
            className="face-chip no-drag"
            title={callActive ? "Finish the call first" : "Só o face"}
            disabled={callActive}
            onClick={collapseToAvatar}
          >
            <span className="face-chip-dot" aria-hidden />
            Só face
          </button>
          <StatusIndicator
            tone={wsOK && backendOK !== false ? "ok" : "bad"}
            title={
              backendOK === false
                ? "Backend down"
                : wsOK
                  ? "WS connected"
                  : "WS disconnected"
            }
            label={
              backendOK === false
                ? "Backend down"
                : wsOK
                  ? "Connected"
                  : "Disconnected"
            }
          />
        </div>

        {fullAccessWarning && !consentDismissed ? (
          <div className="banner warn no-drag" role="status">
            Full-access agents can control a local browser and call Voicee telephony tools.
            Codex/Claude CLIs must already be installed and authenticated.{" "}
            <button type="button" className="linkish" onClick={() => setConsentDismissed(true)}>
              I understand
            </button>
          </div>
        ) : null}

        {backendOK === false ? (
          <div className="banner no-drag">
            Voicee Go unreachable at {backendURL}. Start intact backend (
            <code>cd app/voicee && make dev</code>) or set <code>VOICEE_SPAWN_BACKEND=1</code>.
          </div>
        ) : null}

        {browserHostActive && !browserReveal ? (
          <div className="browser-stealth no-drag" role="status">
            <div className="browser-stealth-pulse" aria-hidden />
            <div className="browser-stealth-copy">
              <strong>Browser em segundo plano</strong>
              <span className="sub">
                {browserProgress?.title || browserProgress?.url || "Agente navegando…"}
              </span>
            </div>
            <button type="button" className="btn stealth-show" onClick={toggleBrowserReveal}>
              Mostrar
            </button>
          </div>
        ) : null}

        {browserVisible ? <BrowserHostSlot active /> : null}

        {idleSurface ? (
          <div className={presentation === "listening" ? "listen-body" : "idle-body"}>
            <div className="avatar-stage avatar-stage-panel no-drag">
              <CompanionAvatar mood={avatarMood} size="lg" />
              <div className="avatar-caption">
                <strong>
                  {speech.state === "listening"
                    ? "Listening — speak a command"
                    : busy
                      ? "Working…"
                      : "Ready when you are"}
                </strong>
                <div className="sub">
                  Dial +E164 below · or “Call Alice” · text / mic
                </div>
              </div>
            </div>

            <div className="chat chat-compact chat-rich no-drag" aria-live="polite">
              {chat.slice(-6).map((m) => (
                <div key={m.key} className={`bubble ${m.role}`}>
                  <div className="who">
                    {m.role === "user" ? "YOU" : m.role === "agent" ? "COMPANION" : "SYSTEM"}
                  </div>
                  <RichMessage text={m.text} rich={m.role === "agent"} />
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            {composer}
            {error ? <div className="err no-drag">{error}</div> : null}
            {speech.error ? <div className="err no-drag">Mic: {speech.error}</div> : null}
            {!speech.supported ? (
              <div className="sub no-drag">Speech recognition unavailable — use text or chips.</div>
            ) : null}
          </div>
        ) : null}

        {presentation === "browser_overlay" && !call ? (
          <div className="idle-body no-drag">
            <div className="sub browser-overlay-caption">
              Agent browser · {browserProgress?.url || browserTabs[0]?.url || "loading…"}
            </div>
            <div className="chat chat-compact chat-rich" aria-live="polite">
              {chat.slice(-5).map((m) => (
                <div key={m.key} className={`bubble ${m.role}`}>
                  <div className="who">
                    {m.role === "user" ? "YOU" : m.role === "agent" ? "COMPANION" : "SYSTEM"}
                  </div>
                  <RichMessage text={m.text} rich={m.role === "agent"} />
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            {composer}
            {error ? <div className="err">{error}</div> : null}
          </div>
        ) : null}

        {(presentation === "call" || presentation === "browser_overlay") && call ? (
          <CallWorkspace
            call={call}
            lines={lines}
            profile={profile}
            durationLabel={durationLabel}
            muted={!!call.muted}
            ptt={ptt}
            busy={busy}
            txState={txState}
            agentReply={agentReply}
            agentState={agentState}
            tab={tab}
            onTab={setTab}
            insights={insights}
            quotes={quotes}
            compare={compare}
            browserOverlay={null}
            composer={composer}
            error={error}
            onMute={() => void toggleMute()}
            onHangup={() => void hangup()}
            onPTTStart={() => void togglePTT(true)}
            onPTTEnd={() => void togglePTT(false)}
            onOpenCRM={() => void runCommand("open https://example.com")}
          />
        ) : null}

        {presentation === "post_call" && terminalCall ? (
          <div className="post-call-body no-drag">
            <strong>Post-call summary</strong>
            <div className="sub">
              {terminalCall.destination} · {terminalCall.state}
              {terminalCall.failReason ? ` · ${terminalCall.failReason}` : ""}
              {terminalCall.transcriptionStatus
                ? ` · transcript: ${terminalCall.transcriptionStatus}`
                : ""}
            </div>
            {profile?.fullName ? (
              <div className="sub">Customer: {profile.fullName}</div>
            ) : null}
            <div className="post-call-transcript">
              <LiveTranscript
                lines={lines}
                customerLabel={profile?.fullName || "CUSTOMER"}
                emptyMessage="No transcript segments captured."
              />
            </div>
            {insights ? (
              <div className="quote">
                <Badge tone="info">SIMULATED</Badge>
                <p>{insights.summary}</p>
                <div className="sub">Actions: {insights.actionItems.join(" · ")}</div>
              </div>
            ) : (
              <div className="sub">Generating insights from finals…</div>
            )}
            {(compare?.quotes || quotes).length > 0 ? (
              <div className="quote">
                <strong>Quotes reviewed</strong>
                <div className="sub">{(compare?.quotes || quotes).length} simulated fixtures</div>
              </div>
            ) : null}
            {composer}
            <button type="button" className="btn primary" onClick={dismissPostCall}>
              Back to idle
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
