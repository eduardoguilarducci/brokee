import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  isAssistantStreaming,
  latestAssistantText,
  type OpenBotAgentEvent,
  type OpenBotBrowserTab,
  type OpenBotConversationSnapshot,
} from "../agent/openbotBridge";
import { withBrowserAutomationPremise } from "../agent/browserAutomationPremise";
import { classifyHubIntent, seedBrowserUrlForIntent } from "../agent/intentRouting";
import { formatOpenBotError } from "../agent/openbotErrors";
import { parseVoiceeShortcut } from "../agent/voiceeShortcuts";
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
} from "../api/client";
import { attachCallMedia } from "../media/webrtcSession";
import type { TranscriptLine } from "../components/LiveTranscript";
import {
  AgentUIState,
  BrowserUIState,
  PresentationState,
  TabId,
  TranscriptionUIState,
  nextPresentation,
} from "../machines/presentation";
import {
  DEMO_INTAKE_URL,
  buildIntakeNavPrompt,
  extractBrokerQuoteNumber,
} from "../state/brokerForm";
import {
  buildBrokerPayload,
  emptyGatherProfile,
  fixtureForPhone,
  initialCrmGather,
  insightsAfterStage,
  profileAfterStage,
  quotesAfterStage,
  type CrmFixture,
  type CrmGatherSnapshot,
  type CrmGatherStage,
  type CrmGatherStageId,
} from "../state/crmScrapeSimulation";
import {
  appendExecutionLog,
  createNavigatorAgent,
  hubResultFromExecutor,
  isNavigatorId,
  NAVIGATOR_AVATAR_COLOR,
  NAVIGATOR_ID,
  withExecutionStatus,
  type ExecutionAgent,
} from "../state/executionAgents";
import {
  isReservedAgentColor,
  normalizeBotList,
  occupiedAgentColors,
  pickNextAgentColor,
  splitMainAndSubBots,
  statusFromAgentUI,
  type AgentExecStatus,
  type BotAvatarColor,
  type OpenBotBotSummary,
} from "../state/openBotBots";
import {
  createBotCloudFirst,
  deleteBotCloudFirst,
  isHubBot,
  reconcileFromCloud,
  updateBotCloudFirst,
  upsertLocalSpecialistToCloud,
  type LocalBotOps,
} from "../state/botCatalogSync";
import { rematchSpecialistColors } from "../state/toolbarPresentation";
import {
  agentWorkspace,
  agentsWorkspace,
  browserWorkspace,
  callsWorkspace,
  homeWorkspace,
  settingsWorkspace,
  suggestWorkspaceOnCallEnd,
  suggestWorkspaceOnCallStart,
  type WorkspaceView,
} from "../state/workspaceNavigation";
import { useSpeechRecognition } from "./useSpeechRecognition";

function localBotOps(): LocalBotOps {
  return {
    listBots: async () => normalizeBotList(await window.voiceeAgent!.listBots()),
    createBot: async (input) => {
      if (!window.voiceeAgent?.createBot) return null;
      try {
        return normalizeBotList([await window.voiceeAgent.createBot(input)])[0] ?? null;
      } catch (err) {
        if (input?.id && window.voiceeAgent.updateBot) {
          return (
            normalizeBotList([
              await window.voiceeAgent.updateBot({
                botId: input.id,
                name: input.name,
                role: input.role,
                description: input.description,
                avatarColor: input.avatarColor,
                avatarShape: input.avatarShape,
              }),
            ])[0] ?? null
          );
        }
        throw err;
      }
    },
    updateBot: async (input) => {
      if (!window.voiceeAgent?.updateBot) return null;
      return normalizeBotList([await window.voiceeAgent.updateBot(input)])[0] ?? null;
    },
    deleteBot: async (botId) => {
      if (!window.voiceeAgent?.deleteBot) return;
      await window.voiceeAgent.deleteBot(botId);
    },
  };
}

/** Keep specialist colors unique (and off reserved hub/nav tints); persist diffs. */
async function syncDistinctBotColors(
  listed: OpenBotBotSummary[],
  hubId: string | null,
): Promise<OpenBotBotSummary[]> {
  const rematched = rematchSpecialistColors(listed, hubId);
  const prevById = new Map(listed.map((b) => [b.id, b]));
  if (!window.voiceeAgent?.updateBot) return rematched;
  for (const bot of rematched) {
    const prev = prevById.get(bot.id);
    if (!prev || prev.avatarColor === bot.avatarColor) continue;
    try {
      await window.voiceeAgent.updateBot({
        botId: bot.id,
        avatarColor: bot.avatarColor,
      });
    } catch {
      // Display rematch still applies if persist fails.
    }
  }
  return rematched;
}

export type ChatTurn = {
  key: string;
  role: "user" | "agent" | "system";
  text: string;
  /** Which surface produced the message — hub centralizes executor results. */
  source?: "main" | "navigator" | string;
};

function speak(text: string) {
  if (!text || typeof window === "undefined" || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {
    // TTS is best-effort
  }
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

export function useCompanionSession() {
  const [backendURL, setBackendURL] = useState("http://127.0.0.1:8080");
  const [apiToken, setApiToken] = useState("");
  const [mediaStatus, setMediaStatus] = useState<string | null>(null);
  const [audioAdapter, setAudioAdapter] = useState("");
  const [backendOK, setBackendOK] = useState<boolean | null>(null);
  const [wsOK, setWsOK] = useState(false);
  const [presentation, setPresentation] = useState<PresentationState>("idle");
  const [workspace, setWorkspace] = useState<WorkspaceView>(homeWorkspace());
  const [listening, setListening] = useState(false);
  const [call, setCall] = useState<CallView | null>(null);
  const [terminalCall, setTerminalCall] = useState<CallView | null>(null);
  const [tab, setTab] = useState<TabId>("conversation");
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [chat, setChat] = useState<ChatTurn[]>([
    {
      key: "welcome",
      role: "agent",
      source: "main",
      text: "Ask me anything. Use Calls to dial, or send a link and I’ll browse for you.",
    },
  ]);
  /** Sidebar executors — Navigator stays pinned idle until a browse task runs. */
  const [executors, setExecutors] = useState<ExecutionAgent[]>(() => [
    createNavigatorAgent(Date.now(), "idle"),
  ]);
  const [agentState, setAgentState] = useState<AgentUIState>("idle");
  const [agentReply, setAgentReply] = useState("Ready — ask Brokee, or open Calls to dial.");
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
  const [speakReplies, setSpeakReplies] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [profileGen, setProfileGen] = useState(0);
  const [crmGather, setCrmGather] = useState<CrmGatherSnapshot | null>(null);
  /** Sticky quote from the confirmation screen — survives gather teardown. */
  const [brokerQuoteNumber, setBrokerQuoteNumber] = useState<string | null>(null);
  const [bots, setBots] = useState<OpenBotBotSummary[]>([]);
  const [mainBotId, setMainBotId] = useState<string | null>(null);
  const [activeBotId, setActiveBotId] = useState<string | null>(null);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [activeTurnBotId, setActiveTurnBotId] = useState<string | null>(null);
  const [botStatuses, setBotStatuses] = useState<Record<string, AgentExecStatus>>({});
  const [browserTabs, setBrowserTabs] = useState<OpenBotBrowserTab[]>([]);
  const [browserReveal, setBrowserReveal] = useState(false);
  const [fullAccessWarning, setFullAccessWarning] = useState(true);
  const [consentDismissed, setConsentDismissed] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);

  const client = useMemo(
    () => createClient(backendURL, { apiToken: apiToken || undefined }),
    [backendURL, apiToken],
  );
  const callStartRef = useRef<number | null>(null);
  const answeredAtRef = useRef<number | null>(null);
  const partialsRef = useRef<Record<string, string>>({});
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const profileReqRef = useRef(0);
  const scrapeGenRef = useRef(0);
  const scrapeTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const lastAssistantRef = useRef("");
  const mediaStopRef = useRef<null | (() => void)>(null);
  const mediaCallIdRef = useRef<string | null>(null);
  const prevCallIdRef = useRef<string | null>(null);
  const callSuggestConsumedRef = useRef<string | null>(null);
  const workspaceRef = useRef<WorkspaceView>(workspace);
  workspaceRef.current = workspace;
  const browserTabsRef = useRef<OpenBotBrowserTab[]>([]);
  const pendingNavigatorResultRef = useRef<string | null>(null);
  /** Last assistant text already mirrored into the Brokee hub chat (dedupe). */
  const lastHubAgentRef = useRef("");
  /**
   * Bot id the user explicitly messaged this turn.
   * Specialist side-channel replies (e.g. Brokee briefing Reviewer) must not land in hub chat.
   */
  const pendingReplyBotIdRef = useRef<string | null>(null);
  /** True only while the current hub turn should stage replies via Navigator. */
  const navTurnActiveRef = useRef(false);
  const navHubAnnouncedRef = useRef(false);
  /**
   * Background on-call Navigator form fill — must not lock the hub composer.
   * Holds enough context to finish gather stages when the confirmation quote arrives.
   */
  const backgroundNavRef = useRef(false);
  /** Prevents re-queuing intake when call.state patches re-render the same call id. */
  const intakeCallIdRef = useRef<string | null>(null);
  /** Warm intake URL once the call answers (before LLM) so fill starts faster. */
  const browserWarmedCallIdRef = useRef<string | null>(null);
  /** Poll confirmation page until quote appears (LLM often finishes before submit lands). */
  const quotePollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** True after first non-empty transcription chunk for the active call. */
  const transcriptLiveRef = useRef(false);
  const [transcriptLive, setTranscriptLive] = useState(false);
  const pendingBrokerFormRef = useRef<{
    gen: number;
    callId: string;
    phone: string;
    fixture: CrmFixture;
    stages: CrmGatherStage[];
    completed: CrmGatherStageId[];
    bestQuoteId: string;
    settled: boolean;
  } | null>(null);
  const busyWatchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeBotIdRef = useRef<string | null>(null);
  const mainBotIdRef = useRef<string | null>(null);
  const botsRef = useRef<OpenBotBotSummary[]>([]);
  const activeTurnBotIdRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  activeBotIdRef.current = activeBotId;
  mainBotIdRef.current = mainBotId;
  botsRef.current = bots;
  activeTurnBotIdRef.current = activeTurnBotId;
  busyRef.current = busy;

  const clearBusyWatch = useCallback(() => {
    if (busyWatchRef.current) {
      clearTimeout(busyWatchRef.current);
      busyWatchRef.current = null;
    }
  }, []);

  const unlockComposer = useCallback(
    (opts?: { agentState?: AgentUIState }) => {
      clearBusyWatch();
      setBusy(false);
      setListening(false);
      if (opts?.agentState) setAgentState(opts.agentState);
    },
    [clearBusyWatch],
  );

  const pushChat = useCallback(
    (role: ChatTurn["role"], text: string, source: ChatTurn["source"] = "main") => {
      setChat((prev) => [
        ...prev,
        { key: `${source}-${role}-${Date.now()}-${prev.length}`, role, text, source },
      ]);
    },
    [],
  );

  const armBusyWatch = useCallback(
    (ms = 90_000) => {
      clearBusyWatch();
      busyWatchRef.current = setTimeout(() => {
        void (async () => {
          if (!busyRef.current) return;
          let detail =
            "OpenBot is still running or stalled. Composer unlocked — use Stop, retry, or check Codex.";
          try {
            const status = (await window.voiceeAgent?.getStatus?.()) as {
              phase?: string;
              message?: string | null;
              providers?: Array<{ id?: string; state?: string; message?: string | null }>;
            } | null;
            const codex = status?.providers?.find((p) => p.id === "codex");
            const raw =
              codex?.message ||
              status?.message ||
              (status?.phase && status.phase !== "ready"
                ? `OpenBot phase: ${status.phase}`
                : "");
            if (raw) detail = formatOpenBotError(raw);
            else if (status?.phase === "ready") {
              detail =
                "Codex did not complete this turn in time (often auth or a stuck browser tool). Try again, or run `codex login` if requests keep failing.";
            }
          } catch {
            // keep default detail
          }
          unlockComposer({ agentState: "idle" });
          navTurnActiveRef.current = false;
          setExecutors((prev) =>
            prev.map((e) =>
              e.id === NAVIGATOR_ID && e.status === "running"
                ? withExecutionStatus(e, "idle")
                : e,
            ),
          );
          pushChat("agent", detail, "main");
        })();
      }, ms);
    },
    [clearBusyWatch, unlockComposer, pushChat],
  );

  /**
   * Keep Navigator in the toolbar.
   * - activate:true → mark running (new task / live browser work)
   * - activate:false → open/view only; never flip idle → running
   */
  const ensureNavigator = useCallback((hint?: string, activate = true) => {
    setExecutors((prev) => {
      const existing = prev.find((e) => e.id === NAVIGATOR_ID);
      if (!existing) {
        let created = createNavigatorAgent(Date.now(), activate ? "running" : "idle");
        if (hint) created = appendExecutionLog(created, "system", hint);
        return [...prev, created];
      }
      let next = existing;
      if (existing.avatarColor !== NAVIGATOR_AVATAR_COLOR) {
        next = { ...next, avatarColor: NAVIGATOR_AVATAR_COLOR };
      }
      if (activate && existing.status !== "running") {
        next = withExecutionStatus(next, "running");
      }
      if (hint) next = appendExecutionLog(next, "system", hint);
      if (next === existing) return prev;
      return prev.map((e) => (e.id === NAVIGATOR_ID ? next : e));
    });
    if (activate) navTurnActiveRef.current = true;
  }, []);

  const pushNavigatorLog = useCallback((role: ChatTurn["role"], text: string) => {
    setExecutors((prev) =>
      prev.map((e) => (e.id === NAVIGATOR_ID ? appendExecutionLog(e, role, text) : e)),
    );
  }, []);

  const flushNavigatorResultToHub = useCallback(
    (result: string, opts?: { final?: boolean }) => {
      const trimmed = result.trim();
      if (!trimmed) return;
      const alreadyMirrored = trimmed === lastHubAgentRef.current;
      if (!alreadyMirrored) {
        const text = hubResultFromExecutor(
          { name: "Brokee Navigator" } as ExecutionAgent,
          trimmed,
        );
        lastHubAgentRef.current = trimmed;
        pushChat("agent", text, "main");
        setAgentReply(text);
        if (speakReplies && workspaceRef.current.type !== "browser") {
          speak(text);
        }
      }
      if (opts?.final) {
        setExecutors((prev) =>
          prev.map((e) => (e.id === NAVIGATOR_ID ? withExecutionStatus(e, "idle") : e)),
        );
      }
    },
    [pushChat, speakReplies],
  );

  const clearQuotePoll = useCallback(() => {
    if (quotePollTimerRef.current) {
      clearInterval(quotePollTimerRef.current);
      quotePollTimerRef.current = null;
    }
  }, []);

  /**
   * Apply confirmation quote onto the live call gather + customer card.
   * Never publishes "quote not found" until allowMissingQuote — form submit can lag the LLM turn.
   */
  const settleBrokerFormFromReply = useCallback(
    async (
      reply: string,
      opts?: { final?: boolean; allowMissingQuote?: boolean; forceQuote?: string | null },
    ) => {
      const pending = pendingBrokerFormRef.current;
      if (!pending || pending.settled) return false;
      if (scrapeGenRef.current !== pending.gen) return false;

      let quote =
        (opts?.forceQuote ? opts.forceQuote : null) || extractBrokerQuoteNumber(reply);

      if (!quote) {
        try {
          const page = await window.voiceeAgent?.readActivePageText?.();
          const pageText = typeof page?.text === "string" ? page.text : "";
          if (pageText) {
            quote = extractBrokerQuoteNumber(pageText);
            if (quote) {
              pushNavigatorLog(
                "system",
                `Scraped confirmation quote from page: ${quote}`,
              );
            }
          }
        } catch {
          // Page scrape is best-effort.
        }
      }

      if (!quote) {
        if (reply.trim()) pushNavigatorLog("agent", reply);
        // Still filling / submitting — keep waiting (caller may start poll).
        if (!opts?.allowMissingQuote) return false;
      }

      clearQuotePoll();
      pending.settled = true;
      const { callId, phone, fixture, stages, bestQuoteId } = pending;
      const completed: CrmGatherStageId[] = [
        ...new Set<CrmGatherStageId>([
          ...pending.completed,
          "submit_form",
          "read_quote",
          "done",
        ]),
      ];
      const doneStage = stages.find((s) => s.id === "done") || stages[stages.length - 1]!;
      const quoteForUi = quote;
      if (quoteForUi) setBrokerQuoteNumber(quoteForUi);

      setCrmGather({
        active: true,
        callId,
        phone,
        stageIndex: stages.length - 1,
        stage: doneStage,
        stages,
        percent: 100,
        url: doneStage.url,
        title: doneStage.title,
        completedIds: completed,
        brokerQuoteNumber: quoteForUi,
      });
      setProfile(profileAfterStage(phone, completed, fixture, quoteForUi));
      setQuotes(quotesAfterStage(completed, fixture));
      setInsights(insightsAfterStage(callId, completed, fixture));
      setCompare({
        contactId: fixture.profile.contactId || phone,
        quotes: fixture.quotes,
        bestId: bestQuoteId,
        rationale: "Carrier comparison after Navigator broker form submit.",
        simulated: true,
      });
      setProfileGen((g) => g + 1);

      const summary = quoteForUi
        ? `new quote received: ${quoteForUi}`
        : `${fixture.profile.fullName || "Customer"} brief ready — form submitted, quote not found on confirmation.`;
      if (reply.trim()) pushNavigatorLog("agent", reply);
      pushNavigatorLog("agent", summary);
      flushNavigatorResultToHub(summary, { final: false });
      setAgentReply(summary);

      const timer = setTimeout(() => {
        if (scrapeGenRef.current !== pending.gen) return;
        setCrmGather((prev) => (prev ? { ...prev, active: false } : null));
        setExecutors((prev) =>
          prev.map((e) =>
            e.id === NAVIGATOR_ID ? withExecutionStatus(e, "idle") : e,
          ),
        );
        backgroundNavRef.current = false;
        navTurnActiveRef.current = false;
        pendingBrokerFormRef.current = null;
      }, 900);
      scrapeTimersRef.current.push(timer);
      return true;
    },
    [clearQuotePoll, flushNavigatorResultToHub, pushNavigatorLog],
  );

  /** Keep scraping the confirmation page until a quote appears (or timeout). */
  const beginQuoteConfirmationPoll = useCallback(
    (seedReply: string) => {
      const pending = pendingBrokerFormRef.current;
      if (!pending || pending.settled) return;
      if (quotePollTimerRef.current) return;

      const gen = pending.gen;
      const { callId, phone, stages } = pending;
      const readStage =
        stages.find((s) => s.id === "read_quote") ||
        stages.find((s) => s.id === "submit_form") ||
        stages[stages.length - 1]!;

      if (!pending.completed.includes("submit_form")) {
        pending.completed.push("submit_form");
      }
      if (!pending.completed.includes("read_quote")) {
        pending.completed.push("read_quote");
      }

      setCrmGather({
        active: true,
        callId,
        phone,
        stageIndex: Math.max(
          0,
          stages.findIndex((s) => s.id === readStage.id),
        ),
        stage: readStage,
        stages,
        percent: readStage.percent,
        url: readStage.url,
        title: readStage.title,
        completedIds: [...pending.completed],
        brokerQuoteNumber: null,
      });
      pushNavigatorLog(
        "system",
        "Waiting for form submission / confirmation quote on the page…",
      );
      setAgentReply("Waiting for form confirmation…");
      setExecutors((prev) =>
        prev.map((e) =>
          e.id === NAVIGATOR_ID ? withExecutionStatus(e, "running") : e,
        ),
      );

      let attempts = 0;
      const maxAttempts = 40; // ~60s @ 1.5s
      const tick = () => {
        void (async () => {
          const live = pendingBrokerFormRef.current;
          if (!live || live.settled || scrapeGenRef.current !== gen) {
            clearQuotePoll();
            return;
          }
          attempts += 1;
          const latest =
            pendingNavigatorResultRef.current ||
            lastAssistantRef.current ||
            seedReply;
          const settled = await settleBrokerFormFromReply(latest, {
            final: true,
            allowMissingQuote: false,
          });
          if (settled) return;
          if (attempts >= maxAttempts) {
            clearQuotePoll();
            pushNavigatorLog(
              "system",
              "Timed out waiting for confirmation quote on the page.",
            );
            void settleBrokerFormFromReply(latest, {
              final: true,
              allowMissingQuote: true,
            });
          }
        })();
      };

      tick();
      quotePollTimerRef.current = setInterval(tick, 1500);
    },
    [clearQuotePoll, pushNavigatorLog, settleBrokerFormFromReply],
  );

  const trySettleOrWaitForQuote = useCallback(
    (reply: string) => {
      void settleBrokerFormFromReply(reply, { final: true, allowMissingQuote: false }).then(
        (settled) => {
          if (settled) return;
          const pending = pendingBrokerFormRef.current;
          if (!pending || pending.settled) return;
          beginQuoteConfirmationPoll(reply);
        },
      );
    },
    [beginQuoteConfirmationPoll, settleBrokerFormFromReply],
  );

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

  const syncActive = useCallback(async (c: VoiceeClient) => {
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
  }, []);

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
            if (!hit?.phone) throw new Error(`No contact matched “${to}”.`);
            to = hit.phone;
            const named = hit.name ? `${hit.name} (${to})` : to;
            const started = await client.dial(to, {
              enableTranscription: true,
              transcriptionConsent: true,
            });
            // Telephony first — reset CRM/intake gates; never start Navigator here.
            setLines([]);
            partialsRef.current = {};
            transcriptLiveRef.current = false;
            setTranscriptLive(false);
            answeredAtRef.current = null;
            intakeCallIdRef.current = null;
            pendingBrokerFormRef.current = null;
            backgroundNavRef.current = false;
            clearQuotePoll();
            pendingReplyBotIdRef.current = null;
            pendingNavigatorResultRef.current = null;
            setCrmGather(null);
            setBrokerQuoteNumber(null);
            setCall(started);
            setTerminalCall(null);
            callStartRef.current = Date.parse(started.createdAt) || Date.now();
            finishLocal(`Calling ${named}…`);
            return true;
          }
          const started = await client.dial(to, {
            enableTranscription: true,
            transcriptionConsent: true,
          });
          setLines([]);
          partialsRef.current = {};
          transcriptLiveRef.current = false;
          setTranscriptLive(false);
          answeredAtRef.current = null;
          intakeCallIdRef.current = null;
          pendingBrokerFormRef.current = null;
          backgroundNavRef.current = false;
          clearQuotePoll();
          pendingReplyBotIdRef.current = null;
          pendingNavigatorResultRef.current = null;
          setCrmGather(null);
          setBrokerQuoteNumber(null);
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
    [call, client, clearQuotePoll, finishLocal],
  );

  const runCommand = useCallback(
    async (raw: string, targetBotId?: string | null) => {
      const text = raw.trim();
      if (!text) return;

      // Telephony must always fire — never block dial/mute/hangup behind OpenBot busy.
      const telephony = parseVoiceeShortcut(text);
      if (telephony) {
        setError(null);
        setCommand("");
        pushChat("user", text, "main");
        try {
          if (await runVoiceeShortcut(text)) {
            await syncActive(client);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg);
          setAgentState("error");
          pushChat("agent", msg, "main");
          setBusy(false);
          setListening(false);
        }
        return;
      }

      if (busyRef.current) {
        pushChat(
          "agent",
          "I’m still working on the previous request. Cancel the turn (X) or wait a moment.",
          "main",
        );
        return;
      }
      setBusy(true);
      setError(null);
      setListening(true);
      setCommand("");
      pushChat("user", text, "main");
      setAgentState("thinking");
      pendingNavigatorResultRef.current = null;
      pendingReplyBotIdRef.current = null;
      lastHubAgentRef.current = "";
      navHubAnnouncedRef.current = false;

      const intent = classifyHubIntent(text);
      navTurnActiveRef.current = intent === "navigation";
      if (intent === "navigation") {
        // Stage Navigator quietly — never steal focus from the current workspace.
        // Live browser only appears when the user clicks the Navigator icon.
        ensureNavigator(`Task: ${text}`, true);
        navHubAnnouncedRef.current = true;
      }

      try {
        if (await runVoiceeShortcut(text)) {
          await syncActive(client);
          navTurnActiveRef.current = false;
          return;
        }
        const agent = window.voiceeAgent;
        if (!agent) {
          throw new Error("OpenBot agent bridge unavailable (run inside Electron).");
        }

        // Surface provider readiness before queuing — avoids silent mailbox stalls.
        let agentPhase: string | null = null;
        let agentPhaseMessage: string | null = null;
        try {
          const status = (await agent.getStatus()) as {
            phase?: string;
            message?: string | null;
          };
          agentPhase = typeof status?.phase === "string" ? status.phase : null;
          agentPhaseMessage = typeof status?.message === "string" ? status.message : null;
        } catch {
          // getStatus failure is non-fatal; sendMessage will still surface provider errors.
        }
        if (agentPhase && agentPhase !== "ready") {
          throw new Error(
            agentPhaseMessage ||
              `OpenBot is ${agentPhase}. Sign in with \`codex login\` or \`claude auth login\`.`,
          );
        }

        // Prefer explicit target (agent workspace), else hub main — not a random idle teammate.
        let id = targetBotId || mainBotId || activeBotId;
        if (!id) {
          const bot = (await agent.ensureDefaultBot()) as { id: string };
          id = bot.id;
          setMainBotId(id);
        } else if (!mainBotId) {
          setMainBotId(id);
        }
        setActiveBotId(id);
        pendingReplyBotIdRef.current = id;
        setBotStatuses((prev) => ({ ...prev, [id]: "running" }));

        // Unpause first (interrupt leaves the OpenBot mailbox paused). Main IPC also does this.
        if (agent.setQueuePaused) {
          await agent.setQueuePaused({ botId: id, paused: false });
        }

        // Navigation / browser-automation turns always carry the speed premise.
        const outbound =
          intent === "navigation" ? withBrowserAutomationPremise(text) : text;
        await agent.sendMessage({ botId: id, text: outbound });

        // Seed browser AFTER the turn is queued — never block sendMessage on page load
        // (Gmail/etc can hang loadURL for a long time).
        if (intent === "navigation" && agent.openBrowser) {
          const seedUrl = seedBrowserUrlForIntent(text);
          if (seedUrl) {
            void agent
              .openBrowser(seedUrl)
              .then(() => pushNavigatorLog("system", `Opened ${seedUrl}`))
              .catch((seedErr) => {
                const seedMsg = seedErr instanceof Error ? seedErr.message : String(seedErr);
                pushNavigatorLog("system", `Browser seed failed: ${seedMsg}`);
              });
          }
        }

        await syncActive(client);
        armBusyWatch(120_000);
      } catch (err) {
        const msg = formatOpenBotError(err instanceof Error ? err.message : String(err));
        setError(msg);
        setAgentState("error");
        pushChat("agent", msg, "main");
        unlockComposer();
        navTurnActiveRef.current = false;
        if (intent === "navigation") {
          setExecutors((prev) =>
            prev.map((e) => (e.id === NAVIGATOR_ID ? withExecutionStatus(e, "failed") : e)),
          );
        }
      }
    },
    [
      activeBotId,
      mainBotId,
      client,
      pushChat,
      pushNavigatorLog,
      runVoiceeShortcut,
      syncActive,
      ensureNavigator,
      armBusyWatch,
      unlockComposer,
    ],
  );

  const interruptAgent = useCallback(async () => {
    const botId = activeTurnBotId || activeBotId || mainBotId;
    const clearNavigatorBadge = () => {
      setExecutors((prev) =>
        prev.map((e) =>
          e.id === NAVIGATOR_ID && (e.status === "running" || e.status === "waiting")
            ? withExecutionStatus(e, "idle")
            : e,
        ),
      );
      navTurnActiveRef.current = false;
      navHubAnnouncedRef.current = false;
    };
    if (!botId || !activeTurnId || !window.voiceeAgent) {
      // Unlock even when turn id was lost (HMR / missed turn-started).
      pendingReplyBotIdRef.current = null;
      unlockComposer({ agentState: "idle" });
      clearNavigatorBadge();
      setActiveTurnId(null);
      setActiveTurnBotId(null);
      return;
    }
    try {
      await window.voiceeAgent.interrupt({ botId, turnId: activeTurnId });
      pendingReplyBotIdRef.current = null;
      unlockComposer({ agentState: "idle" });
      setActiveTurnId(null);
      setActiveTurnBotId(null);
      setBotStatuses((prev) => ({ ...prev, [botId]: "idle" }));
      clearNavigatorBadge();
      pushChat("agent", "Cancelled — the call was left untouched.", "main");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      pendingReplyBotIdRef.current = null;
      unlockComposer({ agentState: "idle" });
      clearNavigatorBadge();
    }
  }, [activeTurnBotId, activeBotId, mainBotId, activeTurnId, pushChat, unlockComposer]);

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
          if (!cancelled) {
            setMainBotId(bot.id);
            setActiveBotId(bot.id);
          }
          let listed = normalizeBotList(await window.voiceeAgent.listBots());
          // Drop leftover "New agent" teammates — keep the hub main bot only.
          if (window.voiceeAgent.deleteBot) {
            const extras = listed.filter(
              (b) => b.id !== bot.id && (b.name === "New agent" || b.role === "New teammate"),
            );
            for (const extra of extras) {
              try {
                await window.voiceeAgent.deleteBot(extra.id);
              } catch {
                // Best-effort cleanup
              }
            }
            if (extras.length) {
              listed = normalizeBotList(await window.voiceeAgent.listBots());
            }
          }
          listed = await reconcileFromCloud(client, localBotOps(), { mainBotId: bot.id });
          listed = await syncDistinctBotColors(listed, bot.id);
          if (!cancelled) setBots(listed);
        }
      } catch {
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
      const evtBotId = typeof evt.botId === "string" ? evt.botId : null;

      switch (evt.type) {
        case "bots-changed": {
          const listed = rematchSpecialistColors(
            normalizeBotList(evt.bots),
            mainBotIdRef.current,
          );
          const prevIds = new Set(botsRef.current.map((b) => b.id));
          setBots(listed);
          void syncDistinctBotColors(listed, mainBotIdRef.current);
          // Tool-created specialists (openbot.create_agent) — upsert into hub catalog.
          for (const bot of listed) {
            if (prevIds.has(bot.id) || isHubBot(bot)) continue;
            void upsertLocalSpecialistToCloud(client, bot).catch(() => {
              // Offline / auth — local bot remains; next boot reconcile seeds if needed.
            });
          }
          break;
        }
        case "turn-started": {
          const turnBot = evtBotId || activeBotIdRef.current || mainBotIdRef.current;
          setActiveTurnId(typeof evt.turnId === "string" ? evt.turnId : null);
          setActiveTurnBotId(turnBot);
          setAgentState("thinking");
          // On-call broker form fill runs in the background — keep the call composer free.
          if (!backgroundNavRef.current) {
            setBusy(true);
            armBusyWatch(180_000);
          }
          if (turnBot) {
            setBotStatuses((prev) => ({ ...prev, [turnBot]: "running" }));
          }
          break;
        }
        case "turn-completed": {
          const turnBot =
            activeTurnBotIdRef.current || evtBotId || activeBotIdRef.current || mainBotIdRef.current;
          const expected = pendingReplyBotIdRef.current;
          const isExpectedTurn = !expected || !evtBotId || evtBotId === expected;
          if (turnBot) {
            setBotStatuses((prev) => ({ ...prev, [turnBot]: "completed" }));
          }
          // Specialist side-turns (Brokee → send_message fan-out) must not unlock the hub turn.
          if (!isExpectedTurn) break;

          const wasBackgroundBroker = backgroundNavRef.current && !!pendingBrokerFormRef.current;
          const stagedReply =
            pendingNavigatorResultRef.current || lastAssistantRef.current || "";
          if (wasBackgroundBroker) {
            // LLM turn may finish before Submit lands — wait/poll for the real quote.
            trySettleOrWaitForQuote(stagedReply || "");
            setAgentState("idle");
            setActiveTurnId(null);
            setActiveTurnBotId(null);
            break;
          }

          pendingReplyBotIdRef.current = null;
          unlockComposer({ agentState: "idle" });
          setActiveTurnId(null);
          setActiveTurnBotId(null);
          // Only this turn's navigation intent stages via Navigator — leftover tabs must not steal Q&A.
          const wasNavTurn = navTurnActiveRef.current;
          const staged =
            pendingNavigatorResultRef.current ||
            (wasNavTurn ? lastAssistantRef.current : null);
          if (staged && wasNavTurn) {
            pendingNavigatorResultRef.current = null;
            flushNavigatorResultToHub(staged, { final: true });
          } else {
            setExecutors((prev) =>
              prev.map((e) =>
                e.id === NAVIGATOR_ID && e.status === "running"
                  ? withExecutionStatus(e, "idle")
                  : e,
              ),
            );
          }
          navTurnActiveRef.current = false;
          navHubAnnouncedRef.current = false;
          break;
        }
        case "conversation": {
          const snapshot = evt.snapshot as OpenBotConversationSnapshot | undefined;
          if (!snapshot) break;
          const replyBotId =
            (typeof snapshot.botId === "string" && snapshot.botId) ||
            (typeof evtBotId === "string" ? evtBotId : null);
          const expectedBotId = pendingReplyBotIdRef.current || mainBotIdRef.current;
          // Drop specialist readiness / brief replies that aren't the bot the user messaged.
          if (expectedBotId && replyBotId && replyBotId !== expectedBotId) {
            break;
          }
          if (snapshot.activeTurnId) setActiveTurnId(snapshot.activeTurnId);
          if (replyBotId) setActiveTurnBotId(replyBotId);
          const reply = latestAssistantText(snapshot);
          const streaming = isAssistantStreaming(snapshot);
          if (reply && reply !== lastAssistantRef.current) {
            lastAssistantRef.current = reply;
            setAgentReply(reply);
            // On-call broker form: mine confirmation quote from Navigator's reply.
            if (backgroundNavRef.current && pendingBrokerFormRef.current) {
              ensureNavigator(undefined, true);
              pendingNavigatorResultRef.current = reply;
              if (!streaming) {
                // Only settle when a quote is present; otherwise keep waiting for submit.
                const hasQuote = !!extractBrokerQuoteNumber(reply);
                if (hasQuote) {
                  void settleBrokerFormFromReply(reply, { final: true });
                } else if (!snapshot.activeTurnId) {
                  trySettleOrWaitForQuote(reply);
                } else {
                  pushNavigatorLog("agent", reply);
                }
              } else {
                pushNavigatorLog("agent", reply);
              }
              break;
            }
            // Generic Brokee answers never route through a sub-agent — only explicit nav turns.
            if (navTurnActiveRef.current) {
              ensureNavigator(undefined, true);
              pushNavigatorLog("agent", reply);
              pendingNavigatorResultRef.current = reply;
              navHubAnnouncedRef.current = true;
              if (!streaming) {
                flushNavigatorResultToHub(reply, {
                  final: !snapshot.activeTurnId,
                });
              }
            } else if (!streaming) {
              if (reply !== lastHubAgentRef.current) {
                lastHubAgentRef.current = reply;
                pushChat("agent", reply, "main");
                if (speakReplies) speak(reply);
              }
            }
          }
          break;
        }
        case "conversation-delta": {
          setAgentState("speaking");
          break;
        }
        case "browser-changed": {
          const tabs = (evt.tabs as OpenBotBrowserTab[]) || [];
          const hadTabs = browserTabsRef.current.length > 0;
          browserTabsRef.current = tabs;
          setBrowserTabs((prev) => {
            if (
              prev.length === tabs.length &&
              prev.every(
                (tab, i) =>
                  tab.id === tabs[i]?.id &&
                  tab.url === tabs[i]?.url &&
                  tab.title === tabs[i]?.title &&
                  tab.loading === tabs[i]?.loading,
              )
            ) {
              return prev;
            }
            return tabs;
          });
          const loading = tabs.some((t) => t.loading);
          if (tabs.length === 0) {
            setBrowser("idle");
            setBrowserProgress(null);
            setBrowserReveal(false);
            // Stay on whatever lane the user chose — never yank focus when tabs clear.
            if (hadTabs) {
              setExecutors((prev) =>
                prev.map((e) =>
                  e.id === NAVIGATOR_ID && e.status === "running"
                    ? withExecutionStatus(e, "idle")
                    : e,
                ),
              );
            }
          } else {
            const active =
              tabs.find((t) => t.id === evt.activeTabId) || tabs[tabs.length - 1];
            const hint = active?.title || active?.url || "Browsing…";
            // Background only — badge/log update, no workspace or focus change.
            ensureNavigator(hadTabs ? undefined : `Navigating: ${hint}`, true);
            const phase = loading ? "navigating" : "reading";
            setBrowser((prev) => (prev === phase ? prev : phase));
            setBrowserProgress((prev) => {
              const next = {
                actionId: active?.id || "browser",
                phase: phase as "navigating" | "reading",
                message: hint,
                percent: loading ? 40 : 100,
                url: active?.url,
                title: active?.title,
              };
              if (
                prev &&
                prev.actionId === next.actionId &&
                prev.phase === next.phase &&
                prev.message === next.message &&
                prev.url === next.url &&
                prev.title === next.title &&
                prev.percent === next.percent
              ) {
                return prev;
              }
              // While loading flaps, keep a stable hint so the Navigator header
              // doesn't reflow the WebContentsView slot on every title tick.
              if (
                prev &&
                prev.actionId === next.actionId &&
                prev.url === next.url &&
                prev.phase === "navigating" &&
                next.phase === "navigating"
              ) {
                return prev;
              }
              return next;
            });
          }
          break;
        }
        case "error": {
          const msg = formatOpenBotError(String(evt.message || "Agent error"));
          const turnBot =
            evtBotId || activeTurnBotIdRef.current || activeBotIdRef.current || mainBotIdRef.current;
          unlockComposer({ agentState: "error" });
          setError(msg);
          if (turnBot) setBotStatuses((prev) => ({ ...prev, [turnBot]: "failed" }));
          if (navTurnActiveRef.current || browserTabsRef.current.length > 0) {
            pushNavigatorLog("system", msg);
            setExecutors((prev) =>
              prev.map((e) => (e.id === NAVIGATOR_ID ? withExecutionStatus(e, "failed") : e)),
            );
          }
          navTurnActiveRef.current = false;
          pushChat("agent", msg, "main");
          break;
        }
        case "status": {
          const status = evt.status as
            | {
                phase?: string;
                message?: string | null;
                providers?: Array<{ id?: string; state?: string; message?: string | null }>;
              }
            | undefined;
          if (!status) break;
          const codex = status.providers?.find((p) => p.id === "codex");
          if (
            codex?.state === "sign-in-required" ||
            (typeof codex?.message === "string" && /401|oauth|unauthorized/i.test(codex.message))
          ) {
            const msg = formatOpenBotError(codex.message || "Codex sign-in required");
            setError(msg);
            if (busyRef.current) {
              unlockComposer({ agentState: "error" });
              pushChat("agent", msg, "main");
            }
          }
          break;
        }
        default:
          break;
      }
    });
    return unsub;
    // Stable subscription — bot ids read via refs so we never miss turn-completed.
  }, [
    client,
    pushChat,
    speakReplies,
    ensureNavigator,
    pushNavigatorLog,
    settleBrokerFormFromReply,
    trySettleOrWaitForQuote,
    flushNavigatorResultToHub,
    armBusyWatch,
    unlockComposer,
  ]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    // Navigator host: never smooth-scroll (layout jitter blinks the overlay).
    if (workspace.type === "browser") {
      chatEndRef.current?.scrollIntoView({ behavior: "auto", block: "nearest" });
      return;
    }
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat, workspace]);

  useEffect(() => {
    const voiceListening = speech.state === "listening";
    setListening(voiceListening || busy);
  }, [speech.state, busy]);

  const callActive = !!(call && !["TERMINATED", "FAILED"].includes(call.state));
  const browserHostActive = browserTabs.length > 0;
  const navigatorAgent = executors.find((e) => e.id === NAVIGATOR_ID) ?? null;
  /** Live browser view only when the user explicitly opens the Navigator workspace. */
  const browserVisible = browserHostActive && workspace.type === "browser";
  // Activity badge ONLY while the Navigator executor is actively working —
  // leftover browser tabs / hub busy must not leave a blue "online" dot.
  const browserAgentStatus: AgentExecStatus =
    navigatorAgent?.status === "running" || navigatorAgent?.status === "waiting"
      ? navigatorAgent.status
      : "idle";

  useEffect(() => {
    // Only tear down the overlay when leaving the Navigator lane.
    // Clearing on browserVisible flaps (tab loading) hid/showed the view and blinked.
    if (workspace.type !== "browser") {
      void window.companion?.setBrowserOverlayBounds?.(null);
    }
  }, [workspace.type]);

  useEffect(() => {
    const callTerminal = !callActive && !!terminalCall;
    setPresentation((current) =>
      nextPresentation({
        current,
        callActive,
        callTerminal,
        listening,
        browserVisible: browserVisible && workspace.type === "browser",
        dismissPostCall: false,
      }),
    );
  }, [call, terminalCall, listening, callActive, browserVisible, workspace.type]);

  // Suggest call/post-call workspace once; never force-lock.
  useEffect(() => {
    const id = call?.id ?? null;
    if (callActive && id && callSuggestConsumedRef.current !== id) {
      callSuggestConsumedRef.current = id;
      setWorkspace((current) => suggestWorkspaceOnCallStart(current, id, true));
      setPanelOpen(true);
    }
    if (!callActive && terminalCall?.id && prevCallIdRef.current) {
      setWorkspace((current) => suggestWorkspaceOnCallEnd(current, terminalCall.id));
    }
    prevCallIdRef.current = id;
  }, [callActive, call?.id, terminalCall?.id]);

  useEffect(() => {
    if (callActive && speech.state === "listening") {
      speech.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callActive]);

  // Warm the intake page as soon as the call answers — no LLM yet, dial stays free.
  useEffect(() => {
    if (!callActive || !call?.id) {
      browserWarmedCallIdRef.current = null;
      return;
    }
    if (call.state !== "ESTABLISHED") return;
    if (browserWarmedCallIdRef.current === call.id) return;
    browserWarmedCallIdRef.current = call.id;
    const agent = window.voiceeAgent;
    if (!agent?.openBrowser) return;
    void agent
      .openBrowser(DEMO_INTAKE_URL, { fresh: true })
      .then(() =>
        pushNavigatorLog("system", `Warmed intake browser · ${DEMO_INTAKE_URL}`),
      )
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        pushNavigatorLog("system", `Intake browser warm failed: ${msg}`);
      });
  }, [callActive, call?.id, call?.state, pushNavigatorLog]);

  useEffect(() => {
    const clearScrapeTimers = () => {
      for (const timer of scrapeTimersRef.current) clearTimeout(timer);
      scrapeTimersRef.current = [];
    };

    if (!callActive || !call?.id) {
      clearScrapeTimers();
      clearQuotePoll();
      scrapeGenRef.current += 1;
      intakeCallIdRef.current = null;
      pendingBrokerFormRef.current = null;
      backgroundNavRef.current = false;
      transcriptLiveRef.current = false;
      setTranscriptLive(false);
      setCrmGather(null);
      // Keep CRM brief (profile / quotes / insights) after hangup.
      return;
    }

    // Telephony stays exclusive until the call is live AND transcript is flowing.
    // Dial / RINGING / media attach must never contend with browser or LLM IPC.
    if (call.state !== "ESTABLISHED" || !transcriptLive) return;

    // One intake per call — ignore later patches.
    if (intakeCallIdRef.current === call.id) return;

    const phone =
      (call.direction || "OUTBOUND") === "INBOUND"
        ? call.callerId || call.destination
        : call.destination || call.callerId;
    if (!phone) return;

    intakeCallIdRef.current = call.id;
    const callId = call.id;
    const gen = ++scrapeGenRef.current;
    clearScrapeTimers();
    profileReqRef.current += 1;

    const fixture = fixtureForPhone(phone);
    const gather0 = initialCrmGather(callId, phone, fixture);
    const stages = gather0.stages;
    const payload = buildBrokerPayload(phone, fixture);
    const earlyStageIds: CrmGatherStageId[] = [
      "open_form",
      "fill_name",
      "fill_dob",
      "fill_phone",
    ];

    const bestQuoteId = fixture.quotes.reduce((best, q) => {
      const bestQ = fixture.quotes.find((x) => x.id === best) || fixture.quotes[0];
      return q.premiumMonthly < (bestQ?.premiumMonthly ?? Infinity) ? q.id : best;
    }, fixture.quotes[0]?.id || "");

    pendingBrokerFormRef.current = {
      gen,
      callId,
      phone,
      fixture,
      stages,
      completed: [],
      bestQuoteId,
      settled: false,
    };

    setProfile(emptyGatherProfile(phone));
    setQuotes([]);
    setInsights(null);
    setCompare(null);
    setBrokerQuoteNumber(null);
    setCrmGather(gather0);
    setProfileGen((g) => g + 1);

    ensureNavigator(`Intake for ${phone}`, true);
    pushNavigatorLog(
      "system",
      `Call live + transcript flowing — starting intake for ${phone}…`,
    );
    // Keep user on Calls; do not steal focus into the browser overlay.
    setBrowserReveal(false);

    const agent = window.voiceeAgent;
    const schedule = (ms: number, fn: () => void) => {
      const timer = setTimeout(() => {
        if (scrapeGenRef.current !== gen) return;
        fn();
      }, ms);
      scrapeTimersRef.current.push(timer);
    };

    const policy = fixture.profile.currentPolicies?.[0];
    const intakePrompt = buildIntakeNavPrompt({
      targetUrl: DEMO_INTAKE_URL,
      fullName: payload.fullName,
      phoneNumber: payload.phoneNumber,
      dateOfBirth: payload.dateOfBirth,
      policyType: policy?.type ?? undefined,
      carrier: policy?.carrier ?? undefined,
      notes: fixture.profile.notes ?? undefined,
      extraFields: {
        "Relationship status": fixture.profile.relationshipStatus || "",
        "Pending actions": (fixture.profile.pendingActions || []).join("; "),
      },
    });

    const applyEarlyStage = (stage: CrmGatherStage, index: number) => {
      const pending = pendingBrokerFormRef.current;
      if (!pending || pending.settled || pending.gen !== gen) return;
      if (!pending.completed.includes(stage.id)) {
        pending.completed.push(stage.id);
      }
      const completed = [...pending.completed];
      const nextIndex = Math.min(index + 1, stages.length - 1);
      const nextStage = stages[nextIndex] ?? stage;

      // Card progress only — do not re-navigate; LLM owns the live tab.
      setCrmGather({
        active: true,
        callId,
        phone,
        stageIndex: index,
        stage: nextStage,
        stages,
        percent: stage.percent,
        url: stage.url,
        title: stage.title,
        completedIds: completed,
        brokerQuoteNumber: null,
      });
      pushNavigatorLog("agent", stage.detail);
      setProfile(profileAfterStage(phone, completed, fixture, null));
      setProfileGen((g) => g + 1);
    };

    // Progressive call-card stages — fully async, never blocks dial/hangup.
    let elapsed = 0;
    stages.forEach((stage, index) => {
      if (!earlyStageIds.includes(stage.id) || stage.durationMs <= 0) return;
      elapsed += stage.durationMs;
      schedule(elapsed, () => applyEarlyStage(stage, index));
    });

    // Mirror submit/read stages while LLM works (settlement comes from agent reply).
    schedule(elapsed + 200, () => {
      const pending = pendingBrokerFormRef.current;
      if (!pending || pending.settled || pending.gen !== gen) return;
      const submitStage = stages.find((s) => s.id === "submit_form");
      const readStage = stages.find((s) => s.id === "read_quote");
      if (!submitStage) return;
      if (!pending.completed.includes("submit_form")) {
        pending.completed.push("submit_form");
      }
      setCrmGather({
        active: true,
        callId,
        phone,
        stageIndex: stages.findIndex((s) => s.id === "submit_form"),
        stage: readStage || submitStage,
        stages,
        percent: submitStage.percent,
        url: submitStage.url,
        title: submitStage.title,
        completedIds: [...pending.completed],
        brokerQuoteNumber: null,
      });
      pushNavigatorLog("agent", submitStage.detail);
      setProfile(profileAfterStage(phone, pending.completed, fixture, null));
      setProfileGen((g) => g + 1);
    });

    // Background Navigator — never flips hub busy / never awaits page load.
    backgroundNavRef.current = true;
    navTurnActiveRef.current = true;
    setExecutors((prev) =>
      prev.map((e) =>
        e.id === NAVIGATOR_ID ? withExecutionStatus(e, "running") : e,
      ),
    );

    const startNavigatorIntake = async () => {
      if (!agent?.sendMessage) {
        throw new Error("OpenBot agent bridge unavailable (run inside Electron).");
      }
      let id = mainBotIdRef.current || activeBotIdRef.current;
      if (!id) {
        const bot = (await agent.ensureDefaultBot()) as { id: string };
        id = bot.id;
        setMainBotId(id);
      }
      // Do not setActiveBotId / pendingReply for hub composer — this is a side channel.
      if (agent.setQueuePaused) {
        await agent.setQueuePaused({ botId: id, paused: false });
      }
      pushNavigatorLog(
        "system",
        "Queued LLM Navigator intake (background; telephony stays free)…",
      );
      // Page should already be warming from ESTABLISHED — only re-open if warm failed.
      if (agent.openBrowser && browserWarmedCallIdRef.current !== callId) {
        void agent.openBrowser(DEMO_INTAKE_URL, { fresh: true }).catch(() => undefined);
        browserWarmedCallIdRef.current = callId;
      }
      await agent.sendMessage({ botId: id, text: intakePrompt });
    };

    // Fire-and-forget — never await in the React effect path.
    void startNavigatorIntake().catch((err) => {
      if (scrapeGenRef.current !== gen) return;
      const msg = err instanceof Error ? err.message : String(err);
      pushNavigatorLog("system", `Navigator intake failed: ${msg}`);
      backgroundNavRef.current = false;
      navTurnActiveRef.current = false;
      setExecutors((prev) =>
        prev.map((e) =>
          e.id === NAVIGATOR_ID ? withExecutionStatus(e, "failed") : e,
        ),
      );
    });
  }, [callActive, call?.id, call?.state, transcriptLive, clearQuotePoll]);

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
    if (mediaCallIdRef.current === id && mediaStopRef.current) return;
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
            if (!res.ready || !res.insights) return;
            // Prefer the staged CRM scrape brief over a later empty/sim overwrite.
            setInsights((prev) => (prev?.simulated ? prev : res.insights!));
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
        if (text.trim() && !transcriptLiveRef.current) {
          transcriptLiveRef.current = true;
          setTranscriptLive(true);
        }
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
        if (text.trim() && !transcriptLiveRef.current) {
          transcriptLiveRef.current = true;
          setTranscriptLive(true);
        }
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
    // Never couple mute to hub busy — telephony stays independent of Navigator.
    try {
      if (call.muted) await client.unmute(call.id);
      else await client.mute(call.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function hangup() {
    if (!call) return;
    // Never couple hangup to hub busy — intake must not block ending the call.
    try {
      await client.hangup(call.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
    callSuggestConsumedRef.current = null;
    setProfile(null);
    setWorkspace(homeWorkspace());
  }

  /** Leave the ended-call screen; keep CRM brief for the next glance on Calls. */
  function dismissEndedCall() {
    setTerminalCall(null);
    setPresentation("idle");
    setLines([]);
    setBrowser("idle");
    setBrowserProgress(null);
    setBrowserReveal(false);
    setTxState("off");
    setCrmGather(null);
    callStartRef.current = null;
    answeredAtRef.current = null;
    callSuggestConsumedRef.current = null;
    setWorkspace(callsWorkspace());
  }

  const openPanel = useCallback(() => setPanelOpen(true), []);

  function collapseToAvatar() {
    if (callActive) return;
    setBrowserReveal(false);
    speech.stop();
    if (workspace.type === "post_call" || presentation === "post_call") {
      dismissPostCall();
      setPanelOpen(false);
      return;
    }
    // Always return to home first so presentation → idle and float sizing (168×168) applies.
    setWorkspace(homeWorkspace());
    setActiveBotId(mainBotId);
    setPresentation("idle");
    setPanelOpen(false);
  }

  function toggleVoice() {
    if (callActive) return;
    if (speech.state === "listening") speech.stop();
    else speech.start();
  }

  function navigateHome() {
    setWorkspace(homeWorkspace());
    setActiveBotId(mainBotId);
    setBrowserReveal(false);
  }

  function navigateSettings() {
    setWorkspace(settingsWorkspace());
    setBrowserReveal(false);
  }

  function navigateBot(botId: string) {
    setActiveBotId(botId);
    setWorkspace(agentWorkspace(botId));
    setBrowserReveal(false);
    setPanelOpen(true);
  }

  function navigateCalls() {
    setBrowserReveal(false);
    setWorkspace(callsWorkspace());
    setPanelOpen(true);
  }

  /** @deprecated Prefer navigateCalls — header return-to-call. */
  function navigateCall() {
    navigateCalls();
  }

  function navigateBrowser() {
    // Explicit user gesture only — this is the sole path that reveals the live browser.
    ensureNavigator(undefined, false);
    setBrowserReveal(true);
    setWorkspace(browserWorkspace());
    setPanelOpen(true);
  }

  function navigateExecutor(id: string) {
    if (isNavigatorId(id)) {
      navigateBrowser();
      return;
    }
    navigateBot(id);
  }

  async function updateBot(input: {
    botId: string;
    name?: string;
    role?: string;
    description?: string;
    avatarColor?: BotAvatarColor;
  }) {
    if (!window.voiceeAgent?.updateBot) return null;
    if (input.avatarColor) {
      const taken = occupiedAgentColors(bots, input.botId);
      if (taken.includes(input.avatarColor) || isReservedAgentColor(input.avatarColor)) {
        setError("That color is already used by another agent.");
        return null;
      }
    }
    try {
      const target = bots.find((b) => b.id === input.botId);
      const updated = await updateBotCloudFirst(client, localBotOps(), {
        ...input,
        isHub: target ? isHubBot(target) : false,
      });
      if (updated) {
        setBots((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      }
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        mainBotId,
      );
      setBots(listed);
      return listed.find((b) => b.id === input.botId) || updated || null;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    }
  }

  async function deleteBot(botId: string) {
    if (!window.voiceeAgent?.deleteBot) return;
    const target = bots.find((b) => b.id === botId);
    if (target && isHubBot(target)) {
      setError("The hub agent cannot be deleted.");
      return;
    }
    try {
      await deleteBotCloudFirst(client, localBotOps(), botId);
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        mainBotId,
      );
      setBots(listed);
      if (activeBotId === botId) {
        setActiveBotId(mainBotId);
      }
      if (workspace.type === "agent" && workspace.botId === botId) {
        navigateHome();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  async function createSpecialistBot(input: {
    name: string;
    role: string;
    description: string;
    avatarColor?: BotAvatarColor;
  }): Promise<OpenBotBotSummary | null> {
    if (!window.voiceeAgent?.createBot) return null;
    setCreateBusy(true);
    try {
      const siblingColors = occupiedAgentColors(bots);
      const avatarColor =
        input.avatarColor &&
        !isReservedAgentColor(input.avatarColor) &&
        !siblingColors.includes(input.avatarColor)
          ? input.avatarColor
          : pickNextAgentColor(siblingColors);
      const bot = await createBotCloudFirst(client, localBotOps(), {
        name: input.name,
        role: input.role,
        description: input.description,
        avatarColor,
      });
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        mainBotId,
      );
      setBots(listed);
      return listed.find((b) => b.id === bot.id) || bot;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setCreateBusy(false);
    }
  }

  async function createBot() {
    if (!window.voiceeAgent?.createBot) return;
    setCreateBusy(true);
    try {
      const avatarColor = pickNextAgentColor(occupiedAgentColors(bots));
      const bot = await createBotCloudFirst(client, localBotOps(), {
        name: "New agent",
        role: "New teammate",
        avatarColor,
      });
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        mainBotId,
      );
      setBots(listed);
      navigateBot(bot.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreateBusy(false);
    }
  }

  function navigateAgents() {
    setWorkspace(agentsWorkspace());
    setPanelOpen(true);
  }

  void tick;
  void profileGen;
  void browser;

  const durationLabel = (() => {
    const view = call ?? terminalCall;
    if (!view) return "0:00";
    const start = answeredAtRef.current || callStartRef.current;
    if (!start) return "0:00";
    if (view.state === "ESTABLISHED") {
      return formatDuration(Date.now() - start);
    }
    // Freeze timer on the ended call screen.
    const endMs = view.endedAt ? Date.parse(view.endedAt) : Date.now();
    return formatDuration(Math.max(0, endMs - start));
  })();

  // Always present a unique-color list to the toolbar (and persist via sync hooks).
  const distinctBots = useMemo(
    () => rematchSpecialistColors(bots, mainBotId),
    [bots, mainBotId],
  );
  const { main: mainBot, subs: subBots } = splitMainAndSubBots(distinctBots, mainBotId);

  const resolvedBotStatuses = useMemo(() => {
    const next: Record<string, AgentExecStatus> = { ...botStatuses };
    const navigatorBusy =
      navigatorAgent?.status === "running" || navigatorAgent?.status === "waiting";
    for (const bot of distinctBots) {
      // When Navigator is actively browsing, keep hub toolbar calm — activity
      // lives on the Navigator badge. Do not require viewing the browser lane.
      if (navigatorBusy && bot.id === mainBotId) {
        next[bot.id] = "idle";
        continue;
      }
      if (!next[bot.id]) {
        next[bot.id] = statusFromAgentUI(
          agentState,
          busy && (activeTurnBotId === bot.id || activeBotId === bot.id),
          activeTurnId,
          bot.id,
          activeTurnBotId,
        );
      }
    }
    for (const exec of executors) {
      next[exec.id] = exec.status;
    }
    return next;
  }, [
    distinctBots,
    botStatuses,
    agentState,
    busy,
    activeTurnId,
    activeTurnBotId,
    activeBotId,
    mainBotId,
    executors,
    navigatorAgent,
  ]);

  // Hub surfaces always talk to the main Brokee bot. Sub-bots only when their agent workspace is open.
  // Executors (Navigator) are UX mirrors — they never receive sendMessage directly.
  const commandTargetBotId = workspace.type === "agent" ? workspace.botId : mainBotId;

  return {
    backendURL,
    apiToken,
    mediaStatus,
    audioAdapter,
    backendOK,
    wsOK,
    presentation,
    workspace,
    setWorkspace,
    listening,
    call,
    terminalCall,
    tab,
    setTab,
    lines,
    chat,
    agentState,
    agentReply,
    command,
    setCommand,
    browserProgress,
    txState,
    insights,
    quotes,
    compare,
    ptt,
    busy,
    error,
    speakReplies,
    setSpeakReplies,
    panelOpen,
    profile,
    crmGather,
    brokerQuoteNumber,
    bots: distinctBots,
    mainBotId,
    mainBot,
    subBots,
    activeBotId,
    activeTurnId,
    botStatuses: resolvedBotStatuses,
    browserTabs,
    browserReveal,
    browserAgentStatus,
    executors,
    navigatorAgent,
    fullAccessWarning,
    consentDismissed,
    setConsentDismissed,
    createBusy,
    chatEndRef,
    callActive,
    browserHostActive,
    browserVisible,
    speech,
    durationLabel,
    commandTargetBotId,
    runCommand,
    interruptAgent,
    toggleMute,
    hangup,
    togglePTT,
    dismissPostCall,
    dismissEndedCall,
    openPanel,
    collapseToAvatar,
    toggleVoice,
    navigateHome,
    navigateSettings,
    navigateAgents,
    navigateBot,
    navigateCall,
    navigateCalls,
    navigateBrowser,
    navigateExecutor,
    createBot,
    createSpecialistBot,
    updateBot,
    deleteBot,
    pushChat,
  };
}

export type CompanionSession = ReturnType<typeof useCompanionSession>;
