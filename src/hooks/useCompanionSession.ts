import { useCallback, useEffect, useRef } from "react";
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
  CatalogLesson,
  CustomerProfile,
  InsightsSnapshot,
  PlatformEvent,
  Quote,
  QuoteCompare,
  VoiceeClient,
  connectEvents,
  createClient,
} from "../api/client";
import type { Lesson } from "../lessons/schema";
import type { LessonCapturePhase } from "../workspaces/LessonsWorkspace";
import { attachCallMedia } from "../media/webrtcSession";
import type { TranscriptLine } from "../components/LiveTranscript";
import {
  clearAllTranscriptPartials,
  clearComposerDraft,
  clearTranscriptPartial,
  formatDuration,
  setComposerDraft,
  setTranscriptPartial,
} from "../hotui";
import {
  appendStreamingReply,
  clearStreamingReply,
  setStreamingReply,
  subscribeStreamingReply,
} from "../hotui/streamingReplyStore";
import { AgentUIState, type TabId } from "../machines/presentation";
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
import { chromeStore } from "../chrome";
import { setCompanionActions, domainStore } from "../domain";
import {
  getChrome,
  getDomain,
  setBotStatusOverrides,
  patchChrome,
  setChrome,
  setDomain,
} from "../domain/sessionFields";
import type { ChatTurn } from "../state/chatTurns";
import {
  appendExecutionLog,
  createLessonsAgent,
  createNavigatorAgent,
  hubResultFromExecutor,
  isLessonsId,
  isNavigatorId,
  LESSONS_ID,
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
  lessonsWorkspace,
  settingsWorkspace,
  suggestWorkspaceOnCallEnd,
  suggestWorkspaceOnCallStart,
  type WorkspaceView,
} from "../state/workspaceNavigation";
import { useSpeechRecognition } from "./useSpeechRecognition";
import { heardCustomerName, normalizeName, splitFullName } from "../crm/callerMatch";
import {
  profileFromResult,
  snapshotFromResult,
  startingSnapshot,
  timingLine,
} from "../crm/crmLookupState";
import { DEFAULT_CRM_URL } from "../crm/crmSettings";
import { extractHeard, mergeHeardName, spokenEmail } from "../crm/heardFields";
import {
  applyHeard,
  canSave,
  draftFromForm,
  draftName,
  editDraftField,
  startingDraft,
  valuesForCrm,
} from "../crm/newContact";
import { formatUsPhone } from "../crm/phone";
import {
  afterSave,
  buildCallSave,
  canSaveCall,
  editChange as editCallChangeValue,
  saveRequest,
  setNote as setCallNoteText,
  setTask as setCallTaskValue,
  toggleChange as toggleCallChangeInclude,
} from "../crm/callSave";
import type { FollowUp } from "../crm/callChanges";
import type { CallCapture, CallOutcome } from "../memory/types";
import { describeCallEnd, isStaleCallEvent, remoteAudioMissing, SILENT_REMOTE_WARNING } from "../domain/callEnd";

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

export type { ChatTurn };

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

export { formatDuration };

/** Re-run when the watched key changes. Store writes inside `run` do not loop if the key is stable. */
/** Running in Electron with Amor's CRM view (Goal 1 caller lookup). */
function hasCrmView(): boolean {
  return typeof window.voiceeAgent?.crmLookup === "function";
}

function watchSession(keyOf: () => string, run: () => void | (() => void)): () => void {
  let key = keyOf();
  let cleanup = run();
  const check = () => {
    const next = keyOf();
    if (next === key) return;
    key = next;
    if (typeof cleanup === "function") cleanup();
    cleanup = run();
  };
  const unsubDomain = domainStore.subscribe(check);
  const unsubChrome = chromeStore.subscribe(check);
  return () => {
    unsubDomain();
    unsubChrome();
    if (typeof cleanup === "function") cleanup();
  };
}

export function useCompanionSession() {
  const clientRef = useRef(
    createClient(getDomain().backendURL, { apiToken: getDomain().apiToken || undefined }),
  );
  const runIntakeRef = useRef<() => void>(() => {});
  const lastNavLoggedRef = useRef("");
  const speechApiRef = useRef<{
    state: "unsupported" | "idle" | "listening" | "error";
    start: () => void;
    stop: () => void;
  } | null>(null);
  const callStartRef = useRef<number | null>(null);
  const answeredAtRef = useRef<number | null>(null);
  /** Call id the broker asked Amor to hang up, to tell "you ended" from "they hung up". */
  const endedHereRef = useRef<string | null>(null);
  /** Call id already warned about missing audio from the other side. */
  const silentRemoteWarnedRef = useRef<string | null>(null);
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
  const workspaceRef = useRef<WorkspaceView>(getChrome().workspace);
  workspaceRef.current = getChrome().workspace;
  const browserTabsRef = useRef<OpenBotBrowserTab[]>([]);
  const pendingNavigatorResultRef = useRef<string | null>(null);
  /** Last assistant text already mirrored into the Amor hub chat (dedupe). */
  const lastHubAgentRef = useRef("");
  /**
   * Bot id the user explicitly messaged this turn.
   * Specialist side-channel replies (e.g. Amor briefing Reviewer) must not land in hub chat.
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
  /** Goal 1 CRM lookup: one automatic lookup per call, then name-driven retries. */
  const crmLookupCallIdRef = useRef<string | null>(null);
  /** A lookup started at Call press runs under "dial:<digits>" until the call has its id. */
  const crmCallAliasRef = useRef<Map<string, string>>(new Map());
  const crmDialLookupRef = useRef<((phone: string) => void) | null>(null);
  const crmLookupGenRef = useRef(0);
  const crmNamesTriedRef = useRef<Set<string>>(new Set());
  /** Transcripts already sent to the name model, and a generation so a new call drops an old answer. */
  const crmHearTriedRef = useRef<Set<string>>(new Set());
  const crmHearGenRef = useRef(0);
  const crmUrlRef = useRef<string>(DEFAULT_CRM_URL);
  /** Calls already kept in Amor's data folder (by call id). */
  const memoryCallsRef = useRef<Map<string, Promise<unknown>>>(new Map());
  /** Poll confirmation page until quote appears (LLM often finishes before submit lands). */
  const quotePollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** True after first non-empty transcription chunk for the active call. */
  const transcriptLiveRef = useRef(false);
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
  function syncRuntimeRefs() {
    const domain = getDomain();
    const chrome = getChrome();
    activeBotIdRef.current = domain.activeBotId;
    mainBotIdRef.current = domain.mainBotId;
    botsRef.current = domain.bots;
    activeTurnBotIdRef.current = domain.activeTurnBotId;
    busyRef.current = domain.busy;
    workspaceRef.current = chrome.workspace;
    browserTabsRef.current = domain.browserTabs;
  }
  syncRuntimeRefs();

  function markTranscriptLive() {
    if (transcriptLiveRef.current) return;
    transcriptLiveRef.current = true;
    runIntakeRef.current();
  }

  useEffect(() => {
    let { backendURL, apiToken } = getDomain();
    clientRef.current = createClient(backendURL, { apiToken: apiToken || undefined });
    const unsubDomain = domainStore.subscribe(() => {
      syncRuntimeRefs();
      const next = getDomain();
      if (next.backendURL === backendURL && next.apiToken === apiToken) return;
      backendURL = next.backendURL;
      apiToken = next.apiToken;
      clientRef.current = createClient(backendURL, { apiToken: apiToken || undefined });
    });
    const unsubChrome = chromeStore.subscribe(syncRuntimeRefs);
    return () => {
      unsubDomain();
      unsubChrome();
    };
  }, []);

  const clearBusyWatch = useCallback(() => {
    if (busyWatchRef.current) {
      clearTimeout(busyWatchRef.current);
      busyWatchRef.current = null;
    }
  }, []);

  const unlockComposer = useCallback(
    (opts?: { agentState?: AgentUIState }) => {
      clearBusyWatch();
      setDomain("busy", false);
      setDomain("listening", false);
      if (opts?.agentState) setDomain("agentState", opts.agentState);
    },
    [clearBusyWatch],
  );

  const pushChat = useCallback(
    (role: ChatTurn["role"], text: string, source: ChatTurn["source"] = "main") => {
      setDomain("chat", (prev) => [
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
          setDomain("executors", (prev) =>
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
    setDomain("executors", (prev) => {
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
    setDomain("executors", (prev) =>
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
          { name: "Amor Navigator" } as ExecutionAgent,
          trimmed,
        );
        lastHubAgentRef.current = trimmed;
        pushChat("agent", text, "main");
        setDomain("agentReply", text);
        if (getDomain().speakReplies && workspaceRef.current.type !== "browser") {
          speak(text);
        }
      }
      if (opts?.final) {
        setDomain("executors", (prev) =>
          prev.map((e) => (e.id === NAVIGATOR_ID ? withExecutionStatus(e, "idle") : e)),
        );
      }
    },
    [pushChat],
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
        // Still filling / submitting — keep waiting (caller may start poll).
        // Do not append the same agent reply on every poll tick.
        if (!opts?.allowMissingQuote) return false;
        if (reply.trim()) pushNavigatorLog("agent", reply);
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
      if (quoteForUi) setDomain("brokerQuoteNumber", quoteForUi);

      setDomain("crmGather", {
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
      setDomain("profile", profileAfterStage(phone, completed, fixture, quoteForUi));
      setDomain("quotes", quotesAfterStage(completed, fixture));
      setDomain("insights", insightsAfterStage(callId, completed, fixture));
      setDomain("compare", {
        contactId: fixture.profile.contactId || phone,
        quotes: fixture.quotes,
        bestId: bestQuoteId,
        rationale: "Carrier comparison after Navigator broker form submit.",
        simulated: true,
      });
      const summary = quoteForUi
        ? `new quote received: ${quoteForUi}`
        : `${fixture.profile.fullName || "Customer"} brief ready — form submitted, quote not found on confirmation.`;
      if (reply.trim()) pushNavigatorLog("agent", reply);
      pushNavigatorLog("agent", summary);
      flushNavigatorResultToHub(summary, { final: false });
      setDomain("agentReply", summary);

      const timer = setTimeout(() => {
        if (scrapeGenRef.current !== pending.gen) return;
        setDomain("crmGather", (prev) => (prev ? { ...prev, active: false } : null));
        setDomain("executors", (prev) =>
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

      setDomain("crmGather", {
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
      setDomain("agentReply", "Waiting for form confirmation…");
      setDomain("executors", (prev) =>
        prev.map((e) =>
          e.id === NAVIGATOR_ID ? withExecutionStatus(e, "running") : e,
        ),
      );

      let attempts = 0;
      const maxAttempts = 20; // ~60s @ 3s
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
      quotePollTimerRef.current = setInterval(tick, 3000);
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
      setDomain("agentReply", reply);
      setDomain("agentState", "idle");
      pushChat("agent", reply);
      if (getDomain().speakReplies) speak(reply);
      setDomain("busy", false);
      setDomain("listening", false);
      clearStreamingReply();
    },
    [pushChat],
  );

  const syncActive = useCallback(async (c: VoiceeClient) => {
    try {
      const active = await c.activeCall();
      if (active) {
        setDomain("call", active);
        setDomain("terminalCall", null);
        callStartRef.current = Date.parse(active.createdAt) || Date.now();
        if (active.state === "ESTABLISHED" && !answeredAtRef.current) {
          answeredAtRef.current = Date.now();
        }
        setDomain("durationStartMs", answeredAtRef.current || callStartRef.current);
        setDomain("durationEndMs", active.endedAt ? Date.parse(active.endedAt) || Date.now() : null,
        );
        setDomain("ptt", !!active.pttActive);
        clearAllTranscriptPartials();
        setDomain("lines", (active.transcripts || [])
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
        setDomain("txState", active.transcription ? "streaming" : "off");
      } else {
        setDomain("call", null);
      }
      setDomain("backendOK", true);
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
      setDomain("backendOK", false);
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
            const res = await clientRef.current.searchContacts(to);
            const hit = res.contacts?.[0];
            if (!hit?.phone) throw new Error(`No contact matched “${to}”.`);
            to = hit.phone;
            const named = hit.name ? `${hit.name} (${to})` : to;
            // The number is known: search the CRM now, in parallel with the dial.
            crmDialLookupRef.current?.(to);
            const started = await clientRef.current.dial(to, {
              enableTranscription: true,
              transcriptionConsent: true,
            });
            // Telephony first — reset CRM/intake gates; never start Navigator here.
            setDomain("lines", []);
            partialsRef.current = {};
            clearAllTranscriptPartials();
            transcriptLiveRef.current = false;
            answeredAtRef.current = null;
            setDomain("durationStartMs", null);
            setDomain("durationEndMs", null);
            intakeCallIdRef.current = null;
            pendingBrokerFormRef.current = null;
            backgroundNavRef.current = false;
            clearQuotePoll();
            pendingReplyBotIdRef.current = null;
            pendingNavigatorResultRef.current = null;
            setDomain("crmGather", null);
            setDomain("brokerQuoteNumber", null);
            setDomain("call", started);
            setDomain("terminalCall", null);
            callStartRef.current = Date.parse(started.createdAt) || Date.now();
            finishLocal(`Calling ${named}…`);
            return true;
          }
          // The number is known: search the CRM now, in parallel with the dial.
          crmDialLookupRef.current?.(to);
          const started = await clientRef.current.dial(to, {
            enableTranscription: true,
            transcriptionConsent: true,
          });
          setDomain("lines", []);
          partialsRef.current = {};
          clearAllTranscriptPartials();
          transcriptLiveRef.current = false;
          answeredAtRef.current = null;
          setDomain("durationStartMs", null);
          setDomain("durationEndMs", null);
          intakeCallIdRef.current = null;
          pendingBrokerFormRef.current = null;
          backgroundNavRef.current = false;
          clearQuotePoll();
          pendingReplyBotIdRef.current = null;
          pendingNavigatorResultRef.current = null;
          setDomain("crmGather", null);
          setDomain("brokerQuoteNumber", null);
          setDomain("call", started);
          setDomain("terminalCall", null);
          callStartRef.current = Date.parse(started.createdAt) || Date.now();
          finishLocal(`Calling ${to}…`);
          return true;
        }
        case "mute": {
          const active = getDomain().call ?? (await clientRef.current.activeCall());
          if (!active) throw new Error("No active call to mute.");
          await clientRef.current.mute(active.id);
          setDomain("call", (prev) => (prev ? { ...prev, muted: true } : { ...active, muted: true }));
          finishLocal("Muted.");
          return true;
        }
        case "unmute": {
          const active = getDomain().call ?? (await clientRef.current.activeCall());
          if (!active) throw new Error("No active call to unmute.");
          await clientRef.current.unmute(active.id);
          setDomain("call", (prev) => (prev ? { ...prev, muted: false } : { ...active, muted: false }));
          finishLocal("Unmuted.");
          return true;
        }
        case "hangup": {
          const active = getDomain().call ?? (await clientRef.current.activeCall());
          if (!active) throw new Error("No active call to hang up.");
          endedHereRef.current = active.id;
          await clientRef.current.hangup(active.id);
          finishLocal("Call ended.");
          return true;
        }
        case "status": {
          const active = await clientRef.current.activeCall();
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
    [clearQuotePoll, finishLocal],
  );

  const runCommand = useCallback(
    async (raw: string, targetBotId?: string | null) => {
      const text = raw.trim();
      if (!text) return;
      clearStreamingReply();

      // Telephony must always fire — never block dial/mute/hangup behind OpenBot busy.
      const telephony = parseVoiceeShortcut(text);
      if (telephony) {
        setDomain("error", null);
        clearComposerDraft();
        pushChat("user", text, "main");
        try {
          if (await runVoiceeShortcut(text)) {
            await syncActive(clientRef.current);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          // The dial failed: stop the CRM search that started with it.
          const pending = crmLookupCallIdRef.current;
          if (pending?.startsWith("dial:")) {
            crmLookupCallIdRef.current = null;
            void window.voiceeAgent?.crmCancel?.().catch(() => undefined);
            setDomain("crmLookup", (prev) => (prev && prev.callId === pending ? null : prev));
          }
          setDomain("error", msg);
          setDomain("agentState", "error");
          pushChat("agent", msg, "main");
          setDomain("busy", false);
          setDomain("listening", false);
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
      setDomain("busy", true);
      setDomain("error", null);
      setDomain("listening", true);
      clearComposerDraft();
      pushChat("user", text, "main");
      setDomain("agentState", "thinking");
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
          await syncActive(clientRef.current);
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
        let id = targetBotId || getDomain().mainBotId || getDomain().activeBotId;
        if (!id) {
          const bot = (await agent.ensureDefaultBot()) as { id: string };
          id = bot.id;
          setDomain("mainBotId", id);
        } else if (!getDomain().mainBotId) {
          setDomain("mainBotId", id);
        }
        setDomain("activeBotId", id);
        pendingReplyBotIdRef.current = id;
        setBotStatusOverrides((prev) => ({ ...prev, [id]: "running" }));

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

        await syncActive(clientRef.current);
        armBusyWatch(120_000);
      } catch (err) {
        const msg = formatOpenBotError(err instanceof Error ? err.message : String(err));
        setDomain("error", msg);
        setDomain("agentState", "error");
        pushChat("agent", msg, "main");
        unlockComposer();
        navTurnActiveRef.current = false;
        if (intent === "navigation") {
          setDomain("executors", (prev) =>
            prev.map((e) => (e.id === NAVIGATOR_ID ? withExecutionStatus(e, "failed") : e)),
          );
        }
      }
    },
    [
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
    clearStreamingReply();
    const botId = getDomain().activeTurnBotId || getDomain().activeBotId || getDomain().mainBotId;
    const clearNavigatorBadge = () => {
      setDomain("executors", (prev) =>
        prev.map((e) =>
          e.id === NAVIGATOR_ID && (e.status === "running" || e.status === "waiting")
            ? withExecutionStatus(e, "idle")
            : e,
        ),
      );
      navTurnActiveRef.current = false;
      navHubAnnouncedRef.current = false;
    };
    const turnId = getDomain().activeTurnId;
    if (!botId || !turnId || !window.voiceeAgent) {
      // Unlock even when turn id was lost (HMR / missed turn-started).
      pendingReplyBotIdRef.current = null;
      unlockComposer({ agentState: "idle" });
      clearNavigatorBadge();
      setDomain("activeTurnId", null);
      setDomain("activeTurnBotId", null);
      return;
    }
    try {
      await window.voiceeAgent.interrupt({ botId, turnId });
      pendingReplyBotIdRef.current = null;
      unlockComposer({ agentState: "idle" });
      setDomain("activeTurnId", null);
      setDomain("activeTurnBotId", null);
      setBotStatusOverrides((prev) => ({ ...prev, [botId]: "idle" }));
      clearNavigatorBadge();
      pushChat("agent", "Cancelled — the call was left untouched.", "main");
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
      pendingReplyBotIdRef.current = null;
      unlockComposer({ agentState: "idle" });
      clearNavigatorBadge();
    }
  }, [pushChat, unlockComposer]);

  const onSpeechFinal = useCallback(
    (transcript: string) => {
      setComposerDraft(transcript);
      void runCommand(transcript);
    },
    [runCommand],
  );

  const speech = useSpeechRecognition({
    onFinal: onSpeechFinal,
    onInterim: (t) => setComposerDraft(t),
  });
  speechApiRef.current = speech;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await window.companion.getConfig();
        if (!cancelled) {
          setDomain("backendURL", cfg.backendURL);
          setDomain("apiToken", cfg.apiToken || "");
          setDomain("fullAccessWarning", cfg.fullAccessWarning !== false);
        }
        const status = await window.companion.backendStatus();
        if (!cancelled) setDomain("backendOK", !!status.ok);
        if (window.voiceeAgent && !cancelled) {
          const bot = (await window.voiceeAgent.ensureDefaultBot()) as { id: string };
          if (!cancelled) {
            setDomain("mainBotId", bot.id);
            setDomain("activeBotId", bot.id);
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
          listed = await reconcileFromCloud(clientRef.current, localBotOps(), { mainBotId: bot.id });
          listed = await syncDistinctBotColors(listed, bot.id);
          if (!cancelled) setDomain("bots", listed);
          if (!cancelled && window.voiceeAgent.getPermissions) {
            try {
              const perms = await window.voiceeAgent.getPermissions();
              if (!cancelled) applyPermissionSnapshot(perms);
            } catch {
              // Permissions probe is best-effort at boot.
            }
          }
        }
      } catch {
        try {
          await clientRef.current.health();
          if (!cancelled) setDomain("backendOK", true);
        } catch {
          if (!cancelled) setDomain("backendOK", false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
          setDomain("bots", listed);
          void syncDistinctBotColors(listed, mainBotIdRef.current);
          // Tool-created specialists (openbot.create_agent) — upsert into hub catalog.
          for (const bot of listed) {
            if (prevIds.has(bot.id) || isHubBot(bot)) continue;
            void upsertLocalSpecialistToCloud(clientRef.current, bot).catch(() => {
              // Offline / auth — local bot remains; next boot reconcile seeds if needed.
            });
          }
          break;
        }
        case "turn-started": {
          clearStreamingReply();
          const turnBot = evtBotId || activeBotIdRef.current || mainBotIdRef.current;
          setDomain("activeTurnId", typeof evt.turnId === "string" ? evt.turnId : null);
          setDomain("activeTurnBotId", turnBot);
          setDomain("agentState", "thinking");
          // On-call broker form fill runs in the background — keep the call composer free.
          if (!backgroundNavRef.current) {
            setDomain("busy", true);
            armBusyWatch(180_000);
          }
          if (turnBot) {
            setBotStatusOverrides((prev) => ({ ...prev, [turnBot]: "running" }));
          }
          break;
        }
        case "turn-completed": {
          const turnBot =
            activeTurnBotIdRef.current || evtBotId || activeBotIdRef.current || mainBotIdRef.current;
          const expected = pendingReplyBotIdRef.current;
          const isExpectedTurn = !expected || !evtBotId || evtBotId === expected;
          if (turnBot) {
            setBotStatusOverrides((prev) => ({ ...prev, [turnBot]: "completed" }));
          }
          // Specialist side-turns (Amor → send_message fan-out) must not unlock the hub turn.
          if (!isExpectedTurn) break;
          clearStreamingReply();

          const wasBackgroundBroker = backgroundNavRef.current && !!pendingBrokerFormRef.current;
          const stagedReply =
            pendingNavigatorResultRef.current || lastAssistantRef.current || "";
          if (wasBackgroundBroker) {
            // LLM turn may finish before Submit lands — wait/poll for the real quote.
            trySettleOrWaitForQuote(stagedReply || "");
            setDomain("agentState", "idle");
            setDomain("activeTurnId", null);
            setDomain("activeTurnBotId", null);
            break;
          }

          pendingReplyBotIdRef.current = null;
          unlockComposer({ agentState: "idle" });
          setDomain("activeTurnId", null);
          setDomain("activeTurnBotId", null);
          // Only this turn's navigation intent stages via Navigator — leftover tabs must not steal Q&A.
          const wasNavTurn = navTurnActiveRef.current;
          const staged =
            pendingNavigatorResultRef.current ||
            (wasNavTurn ? lastAssistantRef.current : null);
          if (staged && wasNavTurn) {
            pendingNavigatorResultRef.current = null;
            flushNavigatorResultToHub(staged, { final: true });
          } else {
            setDomain("executors", (prev) =>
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
          if (snapshot.activeTurnId) setDomain("activeTurnId", snapshot.activeTurnId);
          if (replyBotId) setDomain("activeTurnBotId", replyBotId);
          const reply = latestAssistantText(snapshot);
          const streaming = isAssistantStreaming(snapshot);
          if (!reply) break;
          const changed = reply !== lastAssistantRef.current;
          if (changed) {
            lastAssistantRef.current = reply;
            setDomain("agentReply", reply);
          }
          const backgroundBroker = backgroundNavRef.current && !!pendingBrokerFormRef.current;
          const navTurn = navTurnActiveRef.current;
          if (streaming) {
            setStreamingReply(reply, backgroundBroker || navTurn ? "navigator" : "main");
            if (!changed) break;
            if (backgroundBroker) {
              ensureNavigator(undefined, true);
              pendingNavigatorResultRef.current = reply;
              break;
            }
            if (navTurn) {
              ensureNavigator(undefined, true);
              pendingNavigatorResultRef.current = reply;
              navHubAnnouncedRef.current = true;
            }
            break;
          }
          clearStreamingReply();
          if (backgroundBroker) {
            ensureNavigator(undefined, true);
            pendingNavigatorResultRef.current = reply;
            const hasQuote = !!extractBrokerQuoteNumber(reply);
            if (hasQuote) {
              void settleBrokerFormFromReply(reply, { final: true });
            } else if (!snapshot.activeTurnId) {
              trySettleOrWaitForQuote(reply);
            } else if (changed) {
              pushNavigatorLog("agent", reply);
            }
            break;
          }
          if (navTurn) {
            ensureNavigator(undefined, true);
            pendingNavigatorResultRef.current = reply;
            navHubAnnouncedRef.current = true;
            if (lastNavLoggedRef.current !== reply) {
              lastNavLoggedRef.current = reply;
              pushNavigatorLog("agent", reply);
            }
            flushNavigatorResultToHub(reply, {
              final: !snapshot.activeTurnId,
            });
            break;
          }
          if (reply !== lastHubAgentRef.current) {
            lastHubAgentRef.current = reply;
            pushChat("agent", reply, "main");
            if (getDomain().speakReplies) speak(reply);
          }
          break;
        }
        case "conversation-delta": {
          setDomain("agentState", "speaking");
          const delta = typeof evt.delta === "string" ? evt.delta : "";
          if (!delta) break;
          const source =
            navTurnActiveRef.current || backgroundNavRef.current ? "navigator" : "main";
          appendStreamingReply(delta, source);
          break;
        }
        case "browser-changed": {
          const tabs = (evt.tabs as OpenBotBrowserTab[]) || [];
          const hadTabs = browserTabsRef.current.length > 0;
          browserTabsRef.current = tabs;
          // The agent just opened a page: bring its tab to the front.
          if (!hadTabs && tabs.length > 0 && getDomain().navigatorTab === "crm") showNavigatorTab("agent");
          setDomain("browserTabs", (prev) => {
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
            setDomain("browser", "idle");
            setDomain("browserProgress", null);
            setDomain("browserReveal", false);
            // Stay on whatever lane the user chose — never yank focus when tabs clear.
            if (hadTabs) {
              setDomain("executors", (prev) =>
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
            setDomain("browser", (prev) => (prev === phase ? prev : phase));
            setDomain("browserProgress", (prev) => {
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
          clearStreamingReply();
          const msg = formatOpenBotError(String(evt.message || "Agent error"));
          const turnBot =
            evtBotId || activeTurnBotIdRef.current || activeBotIdRef.current || mainBotIdRef.current;
          unlockComposer({ agentState: "error" });
          setDomain("error", msg);
          if (turnBot) setBotStatusOverrides((prev) => ({ ...prev, [turnBot]: "failed" }));
          if (navTurnActiveRef.current || browserTabsRef.current.length > 0) {
            pushNavigatorLog("system", msg);
            setDomain("executors", (prev) =>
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
            setDomain("error", msg);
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
    // Stable subscription — bot ids and replies are read from refs and the stores.
  }, []);

  useEffect(() => {
    const scroll = () => {
      if (getChrome().workspace.type === "browser") {
        chatEndRef.current?.scrollIntoView({ behavior: "auto", block: "nearest" });
        return;
      }
      chatEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    };
    let chat = getDomain().chat;
    let workspace = getChrome().workspace;
    scroll();
    const unsubDomain = domainStore.subscribe(() => {
      const next = getDomain().chat;
      if (next === chat) return;
      chat = next;
      scroll();
    });
    const unsubChrome = chromeStore.subscribe(() => {
      const next = getChrome().workspace;
      if (next === workspace) return;
      workspace = next;
      scroll();
    });
    const unsubStream = subscribeStreamingReply(scroll);
    return () => {
      unsubDomain();
      unsubChrome();
      unsubStream();
    };
  }, []);

  useEffect(() => {
    setDomain("speechState", speech.state);
    setDomain("speechSupported", speech.supported);
    setDomain("speechError", speech.error);
    const syncListening = () => {
      const voiceListening = speechApiRef.current?.state === "listening";
      setDomain("listening", voiceListening || getDomain().busy);
    };
    syncListening();
    return domainStore.subscribe(syncListening);
  }, [speech.state, speech.supported, speech.error]);

  useEffect(() => {
    // Only tear down the overlay when leaving the Navigator lane.
    // Clearing on browserVisible flaps (tab loading) hid/showed the view and blinked.
    return watchSession(
      () => getChrome().workspace.type,
      () => {
        if (getChrome().workspace.type !== "browser") {
          void window.companion?.setBrowserOverlayBounds?.(null);
        }
      },
    );
  }, []);

  // Suggest call/post-call workspace once; never force-lock.
  useEffect(() => {
    return watchSession(
      () => {
        const domain = getDomain();
        return `${domain.callActive}|${domain.call?.id ?? ""}|${domain.terminalCall?.id ?? ""}`;
      },
      () => {
        const domain = getDomain();
        const id = domain.call?.id ?? null;
        if (domain.callActive && id && callSuggestConsumedRef.current !== id) {
          callSuggestConsumedRef.current = id;
          setChrome("workspace", (current) => suggestWorkspaceOnCallStart(current, id, true));
          setChrome("panelOpen", true);
        }
        const terminalId = domain.terminalCall?.id;
        if (!domain.callActive && terminalId && prevCallIdRef.current) {
          setChrome("workspace", (current) => suggestWorkspaceOnCallEnd(current, terminalId));
        }
        prevCallIdRef.current = id;
      },
    );
  }, []);

  useEffect(() => {
    return watchSession(
      () => String(getDomain().callActive),
      () => {
        if (getDomain().callActive && speechApiRef.current?.state === "listening") {
          speechApiRef.current.stop();
        }
      },
    );
  }, []);

  // Warm the intake page as soon as the call answers — no LLM yet, dial stays free.
  useEffect(() => {
    return watchSession(
      () => {
        const call = getDomain().call;
        return `${getDomain().callActive}|${call?.id ?? ""}|${call?.state ?? ""}`;
      },
      () => {
        const call = getDomain().call;
        if (!getDomain().callActive || !call?.id) {
          browserWarmedCallIdRef.current = null;
          return;
        }
        if (call.state !== "ESTABLISHED") return;
        if (browserWarmedCallIdRef.current === call.id) return;
        browserWarmedCallIdRef.current = call.id;
        const agent = window.voiceeAgent;
        // The broker's CRM view handles the call (Goal 1); no demo intake form.
        if (hasCrmView()) return;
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
      },
    );
  }, [pushNavigatorLog]);

  useEffect(() => {
    const run = () => {
    const clearScrapeTimers = () => {
      for (const timer of scrapeTimersRef.current) clearTimeout(timer);
      scrapeTimersRef.current = [];
    };

    const call = getDomain().call;
    if (!getDomain().callActive || !call?.id) {
      clearScrapeTimers();
      clearQuotePoll();
      scrapeGenRef.current += 1;
      intakeCallIdRef.current = null;
      pendingBrokerFormRef.current = null;
      backgroundNavRef.current = false;
      transcriptLiveRef.current = false;
      setDomain("crmGather", null);
      // Keep CRM brief (profile / quotes / insights) after hangup.
      return;
    }

    // Telephony stays exclusive until the call is live AND transcript is flowing.
    // Dial / RINGING / media attach must never contend with browser or LLM IPC.
    if (call.state !== "ESTABLISHED" || !transcriptLiveRef.current) return;

    // One intake per call — ignore later patches.
    if (intakeCallIdRef.current === call.id) return;

    const phone =
      (call.direction || "OUTBOUND") === "INBOUND"
        ? call.callerId || call.destination
        : call.destination || call.callerId;
    if (!phone) return;
    // Real CRM lookup replaces the simulated broker-form gather (I-20).
    if (hasCrmView()) return;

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
      "fill_fields",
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

    setDomain("profile", emptyGatherProfile(phone));
    setDomain("quotes", []);
    setDomain("insights", null);
    setDomain("compare", null);
    setDomain("brokerQuoteNumber", null);
    setDomain("crmGather", gather0);

    ensureNavigator(`Intake for ${phone}`, true);
    pushNavigatorLog(
      "system",
      `Call live + transcript flowing — starting intake for ${phone}…`,
    );
    // Keep user on Calls; do not steal focus into the browser overlay.
    setDomain("browserReveal", false);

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
      setDomain("crmGather", {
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
      setDomain("profile", profileAfterStage(phone, completed, fixture, null));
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
      setDomain("crmGather", {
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
      setDomain("profile", profileAfterStage(phone, pending.completed, fixture, null));
    });

    // Background Navigator — never flips hub busy / never awaits page load.
    backgroundNavRef.current = true;
    navTurnActiveRef.current = true;
    setDomain("executors", (prev) =>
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
        setDomain("mainBotId", id);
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
      setDomain("executors", (prev) =>
        prev.map((e) =>
          e.id === NAVIGATOR_ID ? withExecutionStatus(e, "failed") : e,
        ),
      );
    });
    };
    runIntakeRef.current = run;
    return watchSession(
      () => {
        const call = getDomain().call;
        return `${getDomain().callActive}|${call?.id ?? ""}|${call?.state ?? ""}`;
      },
      run,
    );
  }, [clearQuotePoll, ensureNavigator, pushNavigatorLog]);

  // ——— Goal 1: find the caller in the broker's web CRM (I-20) ———
  // Amor's CRM view is loaded at launch and driven through the page structure,
  // so a lookup costs only the CRM's own search and record load. Read only.

  const setNavigatorStatus = useCallback((status: AgentExecStatus) => {
    setDomain("executors", (prev) =>
      prev.map((e) => (e.id === NAVIGATOR_ID ? withExecutionStatus(e, status) : e)),
    );
  }, []);

  const runCrmLookup = useCallback(
    (
      reason: "connect" | "name" | "pick",
      name?: { firstName?: string; lastName?: string; email?: string } | null,
      dialed?: { callKey: string; phone: string },
    ) => {
      const agent = window.voiceeAgent;
      const call = getDomain().call;
      if (!agent?.crmLookup) return;
      if (!dialed && !call?.id) return;
      const phone = dialed
        ? dialed.phone
        : (call!.direction || "OUTBOUND") === "INBOUND"
          ? call!.callerId || call!.destination
          : call!.destination || call!.callerId;
      if (!phone) return;
      const callId = dialed ? dialed.callKey : call!.id;
      /** Still this call? A lookup started at dial is renamed to the call's id once it exists. */
      const stillThisCall = () => {
        const live = crmCallAliasRef.current.get(callId) ?? callId;
        const domain = getDomain();
        return (
          domain.call?.id === live || domain.terminalCall?.id === live || crmLookupCallIdRef.current === live
        );
      };
      const gen = ++crmLookupGenRef.current;
      const lookupId = `${callId}:${gen}`;
      const heard = name ? [name.firstName, name.lastName].filter(Boolean).join(" ") || name.email || null : null;
      setDomain(
        "crmLookup",
        startingSnapshot({ callId, lookupId, phone, crmUrl: crmUrlRef.current, heardName: heard }),
      );
      if (reason === "connect") {
        setDomain("profile", { phoneNumber: phone, fullName: null, loadState: "loading" });
      }
      // Searches happen in the Navigator's CRM tab. On a call, the Navigator opens beside
      // the call (as in the prototype); the broker can hide it.
      if (reason === "connect") {
        if (getChrome().workspace.type === "calls") setNavigatorSide(true);
        else showNavigatorTab("crm");
      }
      ensureNavigator(undefined, false);
      setNavigatorStatus("running");
      pushNavigatorLog(
        "system",
        heard
          ? `Finding ${heard} (${phone}) in your CRM…`
          : `Finding ${phone} in your CRM while the call starts…`,
      );
      void agent
        .crmLookup({
          lookupId,
          phone,
          firstName: name?.firstName ?? null,
          lastName: name?.lastName ?? null,
          email: name?.email ?? null,
          // Retries with a heard name or email don't search the phone again.
          skipPhone: reason === "name",
        })
        .then((reply) => {
          if (crmLookupGenRef.current !== gen) return;
          if (!stillThisCall()) return;
          setDomain("crmLookup", (prev) =>
            prev && prev.lookupId === lookupId ? snapshotFromResult(prev, reply) : prev,
          );
          // A retry that finds nobody must not wipe a card the first lookup filled.
          if (reply.status === "found" || reason === "connect") {
            setDomain("profile", profileFromResult(phone, reply));
          }
          pushNavigatorLog("agent", timingLine(reply));
          if (reply.status === "found") {
            const nc = getDomain().newClient;
            const live = crmCallAliasRef.current.get(callId) ?? callId;
            if (nc && (nc.callId === live || nc.callId === callId) && (nc.status === "reading_form" || nc.status === "collecting")) {
              setDomain("newClient", null);
              pushNavigatorLog("system", "Found in your CRM after all, so the new client draft was dropped.");
            }
          }
          setNavigatorStatus(reply.status === "found" ? "completed" : reply.status === "error" ? "failed" : "idle");
        })
        .catch((err) => {
          if (crmLookupGenRef.current !== gen) return;
          const message = err instanceof Error ? err.message : String(err);
          setDomain("crmLookup", (prev) =>
            prev && prev.lookupId === lookupId ? { ...prev, status: "error", message } : prev,
          );
          if (reason === "connect") {
            setDomain("profile", { phoneNumber: phone, fullName: null, loadState: "unavailable" });
          }
          pushNavigatorLog("system", `CRM lookup failed: ${message}`);
          setNavigatorStatus("failed");
        });
    },
    [ensureNavigator, pushNavigatorLog, setNavigatorStatus],
  );

  // Call pressed: the number is known, so the CRM search starts before the dial returns.
  crmDialLookupRef.current = (phone: string) => {
    const digits = phone.replace(/\D/g, "");
    if (!digits) return;
    const callKey = `dial:${digits}:${Date.now()}`;
    if (crmLookupCallIdRef.current) void window.voiceeAgent?.crmCancel?.().catch(() => undefined);
    crmLookupCallIdRef.current = callKey;
    crmNamesTriedRef.current = new Set();
    crmHearTriedRef.current = new Set();
    crmHearGenRef.current += 1;
    setDomain("newClient", null);
    setDomain("callSave", null);
    setDomain("customerMemory", null);
    runCrmLookup("connect", null, { callKey, phone });
  };

  useEffect(() => {
    const agent = window.voiceeAgent;
    if (!agent?.crmLookup) return;
    void agent
      .crmGetSettings()
      .then((s) => {
        crmUrlRef.current = s.url;
      })
      .catch(() => undefined);
    const offStatus = agent.onCrmStatus((s) => {
      crmUrlRef.current = s.url;
    });
    const offProgress = agent.onCrmProgress((p) => {
      setDomain("crmLookup", (prev) =>
        prev && prev.lookupId === p.lookupId && prev.status === "running"
          ? { ...prev, steps: p.steps, elapsedMs: p.elapsedMs }
          : prev,
      );
    });

    // Start the lookup as the call connects.
    const offCall = watchSession(
      () => {
        const call = getDomain().call;
        return `${getDomain().callActive}|${call?.id ?? ""}|${call?.state ?? ""}`;
      },
      () => {
        const call = getDomain().call;
        const pending = crmLookupCallIdRef.current;
        const live = !!call?.id && !["TERMINATED", "FAILED"].includes(call.state);
        if (!live || !call?.id) {
          // A lookup started at Call press waits for the call to appear; the dial path cancels it on failure.
          if (pending?.startsWith("dial:")) return;
          if (pending) void agent.crmCancel().catch(() => undefined);
          crmLookupCallIdRef.current = null;
          return;
        }
        if (pending === call.id) return;
        if (pending?.startsWith("dial:")) {
          const number = (call.destination || call.callerId || "").replace(/\D/g, "");
          const dialed = pending.split(":")[1] ?? "";
          if (number && dialed && (number.endsWith(dialed.slice(-10)) || dialed.endsWith(number.slice(-10)))) {
            // Same call: carry the running (or finished) lookup over to the call's id.
            crmCallAliasRef.current.set(pending, call.id);
            crmLookupCallIdRef.current = call.id;
            setDomain("crmLookup", (prev) => (prev && prev.callId === pending ? { ...prev, callId: call.id } : prev));
            setDomain("newClient", (prev) => (prev && prev.callId === pending ? { ...prev, callId: call.id } : prev));
            return;
          }
        }
        // Incoming (or not started from Amor): search as soon as the call appears, ringing included.
        crmLookupCallIdRef.current = call.id;
        crmNamesTriedRef.current = new Set();
        crmHearTriedRef.current = new Set();
        crmHearGenRef.current += 1;
        runCrmLookup("connect", null);
      },
    );

    // When the number alone isn't enough (shared or not in the CRM), use the name
    // heard on the call. Rules first; the model may quote a name only when the
    // rules still have no surname, and only words that are actually in the transcript.
    const offNames = watchSession(
      () => {
        const lines = getDomain().lines;
        const last = lines[lines.length - 1];
        return `${lines.length}|${last?.final ? 1 : 0}|${getDomain().crmLookup?.status ?? ""}`;
      },
      () => {
        const snap = getDomain().crmLookup;
        const call = getDomain().call;
        if (!snap || !call?.id || snap.callId !== call.id) return;
        if (snap.status !== "ambiguous" && snap.status !== "not_found") return;
        const finalLines = () =>
          getDomain()
            .lines.filter((l) => l.final)
            .map((l) => ({ direction: l.direction, text: l.text }));
        const turns = finalLines();
        const name = heardCustomerName(turns);
        // The latest email said on the call, by either side (a read-back counts).
        let email: string | undefined;
        for (const t of turns) email = spokenEmail(t.text) ?? email;
        const searchHeard = (heard: { firstName?: string; lastName?: string; email?: string }) => {
          const key = `${normalizeName(`${heard.firstName ?? ""} ${heard.lastName ?? ""}`)}|${heard.email ?? ""}`;
          if (crmNamesTriedRef.current.has(key) || crmNamesTriedRef.current.size >= 4) return;
          crmNamesTriedRef.current.add(key);
          runCrmLookup("name", heard);
        };
        // A first name alone can't find someone who isn't matched by phone.
        const usableName = name && (snap.status !== "not_found" || name.lastName) ? name : null;
        if (!usableName && !email) {
          const agent = window.voiceeAgent;
          if (!agent?.crmHearName) return;
          const fp = turns.map((t) => `${t.direction}:${t.text}`).join("\n");
          if (!fp.trim() || crmHearTriedRef.current.has(fp) || crmHearTriedRef.current.size >= 4) return;
          crmHearTriedRef.current.add(fp);
          const gen = crmHearGenRef.current;
          const callId = call.id;
          void agent
            .crmHearName({ turns })
            .then((heard) => {
              if (crmHearGenRef.current !== gen || !heard?.lastName) return;
              const live = getDomain();
              if (live.call?.id !== callId) return;
              const snapNow = live.crmLookup;
              if (!snapNow || snapNow.callId !== callId) return;
              if (snapNow.status !== "not_found" && snapNow.status !== "ambiguous" && snapNow.status !== "running") return;
              const nowTurns = finalLines();
              const nowName = heardCustomerName(nowTurns);
              const nowUsable = nowName && (snapNow.status !== "not_found" || nowName.lastName) ? nowName : null;
              let nowEmail: string | undefined;
              for (const t of nowTurns) nowEmail = spokenEmail(t.text) ?? nowEmail;
              // A later line already gave the rules a name. That search is enough.
              if (nowUsable || nowEmail) return;
              searchHeard(heard);
            })
            .catch(() => undefined);
          return;
        }
        searchHeard({ ...(usableName ?? {}), ...(email ? { email } : {}) });
      },
    );

    return () => {
      offStatus();
      offProgress();
      offCall();
      offNames();
    };
  }, [runCrmLookup]);

  /** Show the CRM (record or sign-in page) in the Navigator's CRM tab. */
  function openCrmRecord() {
    showNavigatorTab("crm");
    // Beside the call when it's open there; otherwise the full Navigator screen.
    if (getChrome().navigatorSide && getChrome().workspace.type === "calls") return;
    setDomain("browserReveal", true);
    setChrome("workspace", browserWorkspace());
    setChrome("panelOpen", true);
  }

  // ——— I-21: caller not in the CRM by phone or by name → new client draft ———
  // The draft is held in Amor and fills in from the call; the CRM is written only
  // when the broker presses Save.

  const finalTurns = () =>
    getDomain()
      .lines.filter((l) => l.final)
      .map((l) => ({ direction: l.direction, text: l.text }));

  /** Call clock ("01:07") for "heard at". */
  const callClock = () => {
    const start = getDomain().durationStartMs;
    const secs = start ? Math.max(0, Math.floor((Date.now() - start) / 1000)) : 0;
    return `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
  };

  const startNewClient = useCallback(
    (callId: string, phone: string) => {
      const agent = window.voiceeAgent;
      if (!agent?.crmNewContactForm) return;
      setDomain("newClient", startingDraft(callId, phone));
      ensureNavigator(undefined, false);
      setNavigatorStatus("running");
      pushNavigatorLog("system", "Not in your CRM by phone or by name. Reading your CRM's New contact form…");
      const fail = (status: "no_form" | "signed_out" | "failed", message: string) => {
        setDomain("newClient", (prev) => (prev && prev.callId === callId ? { ...prev, status, message } : prev));
        pushNavigatorLog("system", message);
        setNavigatorStatus(status === "failed" ? "failed" : "idle");
      };
      void agent
        .crmNewContactForm()
        .then((r) => {
          const cur = getDomain().newClient;
          if (!cur || cur.callId !== callId) return;
          if (r.status === "ok") {
            const draft = draftFromForm(cur, r, formatUsPhone(phone));
            const heard = mergeHeardName(draft.fields, extractHeard(finalTurns(), draft.fields), getDomain().crmLookup?.heardName);
            setDomain("newClient", applyHeard(draft, heard, callClock()));
            pushNavigatorLog(
              "agent",
              `New contact form read in ${r.ms} ms: ${r.fields.filter((f) => f.required).length} required fields. Nothing typed into your CRM.`,
            );
            setNavigatorStatus("completed");
          } else if (r.status === "signed_out") {
            fail("signed_out", "Your CRM signed you out. Sign in once inside Amor to start a new client.");
          } else if (r.status === "no_form") {
            fail("no_form", "Amor couldn't find a New contact form in your CRM. Open your CRM and add the client there.");
          } else {
            fail("failed", `Couldn't read your CRM's New contact form: ${"message" in r ? r.message : r.status}`);
          }
        })
        .catch((err) => fail("failed", `Couldn't read your CRM's New contact form: ${err instanceof Error ? err.message : String(err)}`));
    },
    [ensureNavigator, pushNavigatorLog, setNavigatorStatus],
  );

  useEffect(() => {
    // Start once the name search also came back empty ("probably a new client").
    const offStart = watchSession(
      () => {
        const snap = getDomain().crmLookup;
        return `${snap?.lookupId ?? ""}|${snap?.status ?? ""}|${snap?.callId ?? ""}|${getDomain().call?.id ?? ""}`;
      },
      () => {
        const snap = getDomain().crmLookup;
        const call = getDomain().call;
        if (!snap || !call?.id || snap.callId !== call.id) return;
        // Phone first; then the broker asks for a name or email and Amor searches by
        // those. Only when that also finds nobody does the new-client checklist start.
        // A name or email heard later still re-checks the CRM, and a match drops the draft.
        if (snap.status !== "not_found" || !snap.heardName) return;
        const existing = getDomain().newClient;
        if (existing && existing.callId === call.id) return;
        startNewClient(call.id, snap.phone);
      },
    );
    // Tick fields off as the customer says them.
    const offHeard = watchSession(
      () => {
        const lines = getDomain().lines;
        const last = lines[lines.length - 1];
        const nc = getDomain().newClient;
        return `${lines.length}|${last?.final ? 1 : 0}|${nc?.status ?? ""}|${nc?.fields.length ?? 0}`;
      },
      () => {
        const nc = getDomain().newClient;
        if (!nc || nc.status !== "collecting") return;
        const heard = mergeHeardName(nc.fields, extractHeard(finalTurns(), nc.fields), getDomain().crmLookup?.heardName);
        const next = applyHeard(nc, heard, callClock());
        if (next !== nc) setDomain("newClient", next);
      },
    );
    return () => {
      offStart();
      offHeard();
    };
  }, [startNewClient]);

  function editNewClientField(key: string, value: string) {
    const nc = getDomain().newClient;
    if (!nc || nc.status !== "collecting") return;
    setDomain("newClient", editDraftField(nc, key, value));
  }

  // ——— Hang-up: keep the call in Amor's memory; existing customer → save back to the CRM ———

  /** Final transcript lines as the memory keeps them. */
  const transcriptForMemory = (): CallCapture["transcript"] =>
    getDomain()
      .lines.filter((l) => l.final && l.text.trim())
      .map((l) => ({
        at: typeof l.startMs === "number" && Number.isFinite(l.startMs) ? Math.round(l.startMs / 100) / 10 : null,
        speaker: l.direction === "TX" ? ("broker" as const) : ("customer" as const),
        text: l.text.trim(),
      }));

  /** Keep a call once (a second call waits for the first write). */
  const keepCall = (capture: CallCapture): Promise<unknown> => {
    const agent = window.voiceeAgent;
    if (!agent?.memoryRecordCall) return Promise.resolve(null);
    const prior = memoryCallsRef.current.get(capture.callId);
    if (prior) return prior;
    const p = agent.memoryRecordCall(capture).catch((err) => {
      memoryCallsRef.current.delete(capture.callId);
      console.warn("[memory] could not keep the call", err);
      return null;
    });
    memoryCallsRef.current.set(capture.callId, p);
    return p;
  };

  /** After the call was kept: record what was saved at hang-up. */
  const keepOutcome = (outcome: CallOutcome): Promise<boolean> => {
    const agent = window.voiceeAgent;
    if (!agent?.memorySaveOutcome) return Promise.resolve(false);
    const kept = memoryCallsRef.current.get(outcome.callId) ?? Promise.resolve(null);
    return kept
      .then(() => agent.memorySaveOutcome(outcome))
      .then(() => true)
      .catch((err) => {
        console.warn("[memory] could not save the outcome", err);
        return false;
      });
  };

  useEffect(() => {
    return watchSession(
      () => getDomain().terminalCall?.id ?? "",
      () => {
        const ended = getDomain().terminalCall;
        if (!ended?.id || memoryCallsRef.current.has(ended.id)) return;
        const d = getDomain();
        const lookup = d.crmLookup && d.crmLookup.callId === ended.id ? d.crmLookup : null;
        const record = lookup?.status === "found" ? (lookup.record ?? null) : null;
        const nc = d.newClient && d.newClient.callId === ended.id ? d.newClient : null;
        const endedAt = ended.endedAt ? new Date(ended.endedAt) : new Date();
        const durationSec = d.durationStartMs ? Math.max(0, Math.round(((d.durationEndMs ?? endedAt.getTime()) - d.durationStartMs) / 1000)) : null;
        const inbound = (ended.direction || "OUTBOUND").toUpperCase() === "INBOUND";
        const phone = (inbound ? ended.callerId || ended.destination : ended.destination || ended.callerId) || lookup?.phone || "";
        const turns = finalTurns();
        const draft = record && turns.length ? buildCallSave({ callId: ended.id, record, turns, endedAt, durationSec }) : null;
        const capture: CallCapture = {
          callId: ended.id,
          startedAt: d.durationStartMs ? new Date(d.durationStartMs).toISOString() : ended.createdAt || null,
          endedAt: endedAt.toISOString(),
          durationSec,
          direction: inbound ? "inbound" : "outbound",
          phone,
          customer: {
            name: record?.name ?? (nc?.status === "saved" ? nc.recordName : null) ?? lookup?.heardName ?? null,
            crmRecordUrl: record?.url ?? (nc?.status === "saved" ? nc.recordUrl : null) ?? null,
          },
          crmHost: lookup?.crmHost ?? null,
          crmRecord: record,
          transcript: transcriptForMemory(),
          heardChanges: draft?.changes ?? [],
          mentions: draft?.mentions ?? [],
        };
        void keepCall(capture);
        // A new client saved during the call: remember what was created.
        if (nc?.status === "saved") {
          void keepOutcome({
            callId: ended.id,
            kind: "new_client",
            savedAt: new Date().toISOString(),
            customer: { name: nc.recordName, crmRecordUrl: nc.recordUrl },
            changes: [],
            note: null,
            followUp: null,
            mentions: [],
            crm: null,
            createdFields: nc.fields.filter((f) => f.value).map((f) => ({ label: f.label, value: f.value! })),
          });
        }
        if (draft) {
          setDomain("callSave", draft);
          const n = draft.changes.length;
          pushNavigatorLog(
            "system",
            n
              ? `Call ended. ${n} change${n === 1 ? "" : "s"} heard against ${draft.customerName}'s CRM record, plus a call note. Nothing is written until you press Save.`
              : `Call ended. A call note for ${draft.customerName} is ready. Nothing is written until you press Save.`,
          );
        }
      },
    );
  }, [pushNavigatorLog]);

  // What Amor remembers about the caller, as soon as the CRM lookup knows who it is.
  useEffect(() => {
    return watchSession(
      () => {
        const l = getDomain().crmLookup;
        return `${l?.callId ?? ""}|${l?.status ?? ""}|${l?.recordUrl ?? ""}`;
      },
      () => {
        const agent = window.voiceeAgent;
        const l = getDomain().crmLookup;
        if (!agent?.memoryContext || !l || l.status !== "found") return;
        const callId = l.callId;
        void agent
          .memoryContext({ crmRecordUrl: l.recordUrl, phone: l.phone, name: l.name })
          .then((ctx) => {
            if (getDomain().crmLookup?.callId !== callId) return;
            setDomain("customerMemory", ctx);
          })
          .catch(() => undefined);
      },
    );
  }, []);

  function toggleCallChange(key: string) {
    const cs = getDomain().callSave;
    if (cs) setDomain("callSave", toggleCallChangeInclude(cs, key));
  }
  function editCallChange(key: string, value: string) {
    const cs = getDomain().callSave;
    if (cs) setDomain("callSave", editCallChangeValue(cs, key, value));
  }
  function setCallNote(note: string) {
    const cs = getDomain().callSave;
    if (cs) setDomain("callSave", setCallNoteText(cs, note));
  }
  function setCallTask(task: FollowUp | null, on: boolean) {
    const cs = getDomain().callSave;
    if (cs) setDomain("callSave", setCallTaskValue(cs, task, on));
  }

  const outcomeOf = (cs: NonNullable<ReturnType<typeof getDomain>["callSave"]>, kind: CallOutcome["kind"], crm: CallOutcome["crm"]): CallOutcome => ({
    callId: cs.callId,
    kind,
    savedAt: new Date().toISOString(),
    customer: { name: cs.customerName, crmRecordUrl: cs.recordUrl },
    changes: cs.changes,
    note: cs.note.trim() || null,
    followUp: cs.taskOn ? cs.task : null,
    mentions: cs.mentions,
    crm,
  });

  /** The broker pressed Save on the hang-up panel: the only moment Amor writes to this record. */
  function saveCall() {
    const agent = window.voiceeAgent;
    const cs = getDomain().callSave;
    if (!agent?.crmUpdateRecord || !cs || !canSaveCall(cs)) return;
    const req = saveRequest(cs);
    setDomain("callSave", { ...cs, status: "saving", message: null });
    setNavigatorStatus("running");
    pushNavigatorLog("system", `You pressed Save. Updating ${cs.customerName} in your CRM…`);
    void agent
      .crmUpdateRecord({ recordUrl: cs.recordUrl, name: cs.customerName, ...req })
      .then((r) => {
        const cur = getDomain().callSave;
        if (!cur || cur.callId !== cs.callId) return;
        const next = afterSave(cur, r);
        setDomain("callSave", next);
        for (const line of next.results) pushNavigatorLog("agent", line.text);
        setNavigatorStatus(next.status === "saved" ? "completed" : "failed");
        void keepOutcome(outcomeOf(next, "update_record", { fields: r.fields, note: r.note, task: r.task })).then((ok) => {
          if (!ok) return;
          const now = getDomain().callSave;
          if (now && now.callId === cs.callId && !now.results.some((x) => x.part === "memory")) {
            setDomain("callSave", { ...now, results: [...now.results, { part: "memory", status: "done", text: "Kept in Amor's memory." }] });
          }
        });
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        setDomain("callSave", (prev) => (prev && prev.callId === cs.callId ? { ...prev, status: "failed", message } : prev));
        pushNavigatorLog("system", `Couldn't save to your CRM: ${message}`);
        setNavigatorStatus("failed");
      });
  }

  /** Keep the note and task in Amor only (nothing written to the CRM). */
  function keepCallInAmor() {
    const cs = getDomain().callSave;
    if (!cs || cs.status === "saving") return;
    const none = { status: "skipped" as const };
    void keepOutcome(outcomeOf(cs, "memory_only", { fields: none, note: none, task: none })).then((ok) => {
      setDomain("callSave", (prev) =>
        prev && prev.callId === cs.callId
          ? {
              ...prev,
              status: ok ? "kept" : prev.status,
              message: ok ? null : "Couldn't write to Amor's data folder.",
              results: ok ? [{ part: "memory", status: "done", text: "Kept in Amor's memory. Nothing was written to your CRM." }] : prev.results,
            }
          : prev,
      );
    });
  }

  /** Open this call's folder (or the data folder) in Finder. */
  function revealCallData(callId?: string | null) {
    void window.voiceeAgent?.memoryReveal?.(callId ?? null).catch((err) => console.warn("[memory] reveal failed", err));
  }

  /** The broker pressed Save: the only moment Amor writes to the CRM. */
  function saveNewClient() {
    const agent = window.voiceeAgent;
    const nc = getDomain().newClient;
    if (!agent?.crmCreateContact || !nc || !canSave(nc)) return;
    const name = draftName(nc) ?? "New client";
    setDomain("newClient", { ...nc, status: "saving", message: null, fresh: [] });
    setNavigatorStatus("running");
    pushNavigatorLog("system", `You pressed Save. Creating ${name} in your CRM…`);
    const failed = (message: string) => {
      setDomain("newClient", (prev) => (prev && prev.callId === nc.callId ? { ...prev, status: "collecting", message } : prev));
      pushNavigatorLog("system", message);
      setNavigatorStatus("failed");
    };
    void agent
      .crmCreateContact({ values: valuesForCrm(nc), name })
      .then((r) => {
        const cur = getDomain().newClient;
        if (!cur || cur.callId !== nc.callId) return;
        if (r.status === "created") {
          const recordName = r.record.name || name;
          setDomain("newClient", { ...cur, status: "saved", recordUrl: r.record.url, recordName, message: null });
          // Saved after hang-up: the call is already kept, so record what was created now.
          if (getDomain().terminalCall?.id === cur.callId && memoryCallsRef.current.has(cur.callId)) {
            void keepOutcome({
              callId: cur.callId,
              kind: "new_client",
              savedAt: new Date().toISOString(),
              customer: { name: recordName, crmRecordUrl: r.record.url },
              changes: [],
              note: null,
              followUp: null,
              mentions: [],
              crm: null,
              createdFields: cur.fields.filter((f) => f.value).map((f) => ({ label: f.label, value: f.value! })),
            });
          }
          setDomain("profile", {
            contactId: r.record.url,
            phoneNumber: formatUsPhone(nc.phone),
            fullName: recordName,
            relationshipStatus: "New client",
            loadState: "known",
            recordUrl: r.record.url,
            notes: null,
          });
          pushNavigatorLog("agent", `Created ${recordName} in your CRM in ${r.ms} ms.`);
          setNavigatorStatus("completed");
        } else if (r.status === "rejected") {
          failed(`Your CRM didn't accept it: ${r.errors.join(" · ")}`);
        } else {
          failed(r.message);
        }
      })
      .catch((err) => failed(err instanceof Error ? err.message : String(err)));
  }

  /** Bring a Navigator tab to the front (the CRM view or the agent browser share one slot). */
  function showNavigatorTab(tab: "crm" | "agent") {
    const agent = window.voiceeAgent;
    if (tab === "crm" && typeof agent?.crmReveal !== "function") return;
    setDomain("navigatorTab", tab);
    void agent?.crmReveal?.(tab === "crm").catch(() => undefined);
  }

  /** Navigator beside the call: the window widens and the call stays on the left. */
  function setNavigatorSide(on: boolean) {
    if (on && typeof window.voiceeAgent?.crmReveal === "function" && getDomain().crmLookup) showNavigatorTab("crm");
    setChrome("navigatorSide", on);
  }

  /** Broker picked one of the people who share the number. */
  function pickCrmCandidate(title: string) {
    const name = splitFullName(title);
    crmNamesTriedRef.current.add(normalizeName(title));
    runCrmLookup("pick", name);
  }

  useEffect(() => {
    const open = () => {
      const domain = getDomain();
      const client = clientRef.current;
      const unsub = connectEvents(
        domain.backendURL,
        (evt) => handleEvent(evt, client),
        (ok) => setDomain("wsOK", ok),
        domain.apiToken || undefined,
      );
      void syncActive(client);
      return unsub;
    };
    let stop = open();
    let url = getDomain().backendURL;
    let token = getDomain().apiToken;
    const unsub = domainStore.subscribe(() => {
      const domain = getDomain();
      if (domain.backendURL === url && domain.apiToken === token) return;
      url = domain.backendURL;
      token = domain.apiToken;
      stop();
      stop = open();
    });
    return () => {
      unsub();
      stop();
    };
  }, [syncActive]);

  useEffect(() => {
    const load = () => {
      void clientRef.current
        .config()
        .then((cfg) => {
          const adapter = typeof cfg.audioAdapter === "string" ? cfg.audioAdapter : "";
          setDomain("audioAdapter", adapter);
        })
        .catch(() => setDomain("audioAdapter", ""));
    };
    load();
    let url = getDomain().backendURL;
    let token = getDomain().apiToken;
    return domainStore.subscribe(() => {
      const domain = getDomain();
      if (domain.backendURL === url && domain.apiToken === token) return;
      url = domain.backendURL;
      token = domain.apiToken;
      load();
    });
  }, []);

  useEffect(() => {
    return watchSession(
      () => {
        const domain = getDomain();
        const call = domain.call;
        return `${call?.id ?? ""}|${call?.state ?? ""}|${domain.backendURL}|${domain.apiToken}|${domain.audioAdapter}`;
      },
      () => {
        const domain = getDomain();
        const call = domain.call;
        const id = call?.id;
        const terminal = !call || ["TERMINATED", "FAILED", "TERMINATING"].includes(call.state);
        const backendURL = domain.backendURL;
        const apiToken = domain.apiToken;
        if (!id || terminal || domain.audioAdapter !== "webrtc") {
          mediaStopRef.current?.();
          mediaStopRef.current = null;
          mediaCallIdRef.current = null;
          setDomain("mediaStatus", null);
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
              onStatus: (status) => {
                if (!cancelled) setDomain("mediaStatus", status);
              },
              onError: (err) => {
                if (!cancelled) setDomain("error", `Media: ${err.message}`);
              },
            });
            if (cancelled) {
              stop();
              return;
            }
            mediaStopRef.current = stop;
          } catch (err) {
            if (!cancelled) {
              setDomain("mediaStatus", null);
              setDomain(
                "error",
                err instanceof Error ? `Media attach failed: ${err.message}` : String(err),
              );
            }
          }
        })();
        return () => {
          cancelled = true;
        };
      },
    );
  }, []);

  function handleEvent(evt: PlatformEvent, c: VoiceeClient) {
    switch (evt.type) {
      case "call.created":
      case "call.state.changed": {
        setDomain("call", (prev) => {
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
            setDomain("durationStartMs", answeredAtRef.current);
            setDomain("durationEndMs", null);
          } else if (callStartRef.current) {
            setDomain("durationStartMs", (prev) => prev ?? callStartRef.current);
          }
          return next;
        });
        setDomain("terminalCall", null);
        break;
      }
      case "call.terminated":
      case "call.failed": {
        // A late event for an earlier call must not close the call on screen.
        if (isStaleCallEvent(evt.callId, getDomain().call?.id)) break;
        const endedAtMs = Date.now();
        const endedAtIso = new Date(endedAtMs).toISOString();
        const endedCallId = evt.callId || getDomain().call?.id || "";
        const endNote = describeCallEnd({
          eventType: evt.type as "call.terminated" | "call.failed",
          endedHere: !!endedCallId && endedHereRef.current === endedCallId,
          answeredAtMs: answeredAtRef.current,
          endedAtMs,
          reason: evt.data?.reason ? String(evt.data.reason) : undefined,
        });
        let wasOnScreen = false;
        setDomain("call", (prev) => {
          if (!prev) return prev;
          wasOnScreen = true;
          const ended: CallView = {
            ...prev,
            state: String(evt.data?.state || (evt.type === "call.failed" ? "FAILED" : "TERMINATED")),
            failReason: evt.data?.reason ? String(evt.data.reason) : endNote,
            endedAt: endedAtIso,
          };
          setDomain("terminalCall", ended);
          return null;
        });
        // Say plainly when the other side closed the call, so it never looks like Amor dropped it.
        if (wasOnScreen && evt.type === "call.terminated" && endedHereRef.current !== endedCallId) {
          pushChat("agent", endNote);
        }
        endedHereRef.current = null;
        setDomain("durationEndMs", Date.parse(endedAtIso) || Date.now());
        clearAllTranscriptPartials();
        setDomain("ptt", false);
        setDomain("browser", "idle");
        setDomain("txState", "finalizing");
        if (evt.callId) {
          void c.insights(evt.callId).then((res) => {
            if (!res.ready || !res.insights) return;
            // Prefer the staged CRM scrape brief over a later empty/sim overwrite.
            setDomain("insights", (prev) => (prev?.simulated ? prev : res.insights!));
          });
        }
        break;
      }
      case "call.mute.changed":
        setDomain("call", (prev) => (prev ? { ...prev, muted: !!evt.data?.muted } : prev));
        break;
      case "ptt.changed":
        setDomain("ptt", !!evt.data?.active);
        break;
      case "transcription.partial": {
        const direction = String(evt.data?.direction || "TX");
        const text = String(evt.data?.text || "");
        partialsRef.current[direction] = text;
        setDomain("txState", "streaming");
        if (text.trim()) markTranscriptLive();
        // HotUI store — LiveTranscript merges; Domain session stays quiet.
        setTranscriptPartial({
          key: `partial-${direction}`,
          direction,
          text,
          final: false,
          simulated: !!evt.data?.simulated,
          startMs: evt.data?.startMs != null ? Number(evt.data.startMs) : undefined,
          language: evt.data?.language ? String(evt.data.language) : undefined,
        });
        break;
      }
      case "transcription.final": {
        const direction = String(evt.data?.direction || "TX");
        const text = String(evt.data?.text || "");
        delete partialsRef.current[direction];
        clearTranscriptPartial(direction);
        if (text.trim()) markTranscriptLive();
        setDomain("lines", (prev) => {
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
        setDomain("txState", "error");
        break;
      case "transcription.started":
        setDomain("txState", "streaming");
        break;
      case "transcription.stopped":
        setDomain("txState", "finalizing");
        break;
      case "transcription.reconnecting":
        setDomain("txState", "error");
        break;
      case "transcription.gap":
        setDomain("txState", "streaming");
        break;
      case "insights.ready":
        setDomain("insights", {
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
        if (Array.isArray(evt.data?.quotes)) setDomain("quotes", evt.data?.quotes as Quote[]);
        if (evt.data?.compare) setDomain("compare", evt.data.compare as QuoteCompare);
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
        setDomain("browserProgress", progress);
        if (evt.type === "browser.error") setDomain("browser", "error");
        else if (progress.phase === "completed") setDomain("browser", "completed");
        else if (progress.phase === "reading") setDomain("browser", "reading");
        else setDomain("browser", "navigating");
        break;
      }
      case "media.diagnostics": {
        // Warning only: a call with no audio from the other side keeps running.
        // Never hang up here; only the broker or the other side ends a call.
        const callId = getDomain().call?.id;
        if (!callId || isStaleCallEvent(evt.callId, callId)) break;
        if (silentRemoteWarnedRef.current === callId) break;
        const rx = evt.data?.rxFrames;
        if (remoteAudioMissing(typeof rx === "number" ? rx : undefined, answeredAtRef.current, Date.now())) {
          silentRemoteWarnedRef.current = callId;
          setDomain("error", SILENT_REMOTE_WARNING);
        }
        break;
      }
      case "agent.state.changed":
        setDomain("agentState", (evt.data?.state as AgentUIState) || "idle");
        break;
      case "agent.message":
        setDomain("agentReply", String(evt.data?.text || ""));
        break;
      default:
        break;
    }
  }

  async function toggleMute() {
    const call = getDomain().call;
    if (!call) return;
    // Never couple mute to hub busy — telephony stays independent of Navigator.
    try {
      if (call.muted) await clientRef.current.unmute(call.id);
      else await clientRef.current.mute(call.id);
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
    }
  }

  async function hangup() {
    const call = getDomain().call;
    if (!call) return;
    // Never couple hangup to hub busy — intake must not block ending the call.
    endedHereRef.current = call.id;
    try {
      await clientRef.current.hangup(call.id);
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
    }
  }

  async function togglePTT(start: boolean) {
    const call = getDomain().call;
    if (!call) return;
    try {
      if (start) await clientRef.current.pttStart(call.id);
      else await clientRef.current.pttEnd(call.id);
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
    }
  }

  function dismissPostCall() {
    setDomain("terminalCall", null);
    setChrome("presentation", "idle");
    setDomain("lines", []);
    clearAllTranscriptPartials();
    setDomain("insights", null);
    setDomain("quotes", []);
    setDomain("compare", null);
    setDomain("browser", "idle");
    setDomain("browserProgress", null);
    setDomain("browserReveal", false);
    setDomain("txState", "off");
    callStartRef.current = null;
    answeredAtRef.current = null;
    setDomain("durationStartMs", null);
    setDomain("durationEndMs", null);
    callSuggestConsumedRef.current = null;
    setDomain("profile", null);
    setChrome("workspace", homeWorkspace());
  }

  /** Leave the ended-call screen; keep CRM brief for the next glance on Calls. */
  function dismissEndedCall() {
    setDomain("terminalCall", null);
    setChrome("presentation", "idle");
    setDomain("lines", []);
    clearAllTranscriptPartials();
    setDomain("browser", "idle");
    setDomain("browserProgress", null);
    setDomain("browserReveal", false);
    setDomain("txState", "off");
    setDomain("crmGather", null);
    setDomain("crmLookup", null);
    setDomain("newClient", null);
    setDomain("callSave", null);
    setDomain("customerMemory", null);
    setChrome("navigatorSide", false);
    callStartRef.current = null;
    answeredAtRef.current = null;
    setDomain("durationStartMs", null);
    setDomain("durationEndMs", null);
    callSuggestConsumedRef.current = null;
    setChrome("workspace", callsWorkspace());
  }

  const openPanel = useCallback(() => setChrome("panelOpen", true), []);

  function collapseToAvatar() {
    if (getDomain().callActive) return;
    setDomain("browserReveal", false);
    speechApiRef.current?.stop();
    if (getChrome().workspace.type === "post_call" || getChrome().presentation === "post_call") {
      dismissPostCall();
      setChrome("panelOpen", false);
      return;
    }
    // One chrome patch → one shell resize IPC (stacked setChrome was resizing 2–3×).
    setDomain("activeBotId", getDomain().mainBotId);
    patchChrome({
      workspace: homeWorkspace(),
      presentation: "idle",
      panelOpen: false,
    });
  }

  function toggleVoice() {
    const speechApi = speechApiRef.current;
    if (getDomain().callActive || !speechApi) return;
    if (speechApi.state === "listening") speechApi.stop();
    else speechApi.start();
  }

  function navigateHome() {
    setChrome("workspace", homeWorkspace());
    setDomain("activeBotId", getDomain().mainBotId);
    setDomain("browserReveal", false);
  }

  function navigateSettings() {
    setChrome("workspace", settingsWorkspace());
    setDomain("browserReveal", false);
  }

  function navigateBot(botId: string) {
    setDomain("activeBotId", botId);
    setChrome("workspace", agentWorkspace(botId));
    setDomain("browserReveal", false);
    setChrome("panelOpen", true);
  }

  function navigateCalls() {
    setDomain("browserReveal", false);
    setChrome("workspace", callsWorkspace());
    setChrome("panelOpen", true);
  }

  /** @deprecated Prefer navigateCalls — header return-to-call. */
  function navigateCall() {
    navigateCalls();
  }

  function navigateBrowser() {
    // Keep whichever Navigator tab (CRM or agent browser) is in front.
    setChrome("navigatorSide", false);
    // Explicit user gesture only — this is the sole path that reveals the live browser.
    ensureNavigator(undefined, false);
    setDomain("browserReveal", true);
    setChrome("workspace", browserWorkspace());
    setChrome("panelOpen", true);
  }

  function setLessonsExecutorStatus(status: AgentExecStatus, logText?: string) {
    setDomain("executors", (prev) => {
      const existing = prev.find((e) => e.id === LESSONS_ID) ?? createLessonsAgent();
      let next = withExecutionStatus(existing, status);
      if (logText) next = appendExecutionLog(next, "system", logText);
      const others = prev.filter((e) => e.id !== LESSONS_ID);
      const nav = others.find((e) => e.id === NAVIGATOR_ID);
      const rest = others.filter((e) => e.id !== NAVIGATOR_ID);
      return [
        nav ?? createNavigatorAgent(),
        next,
        ...rest,
      ];
    });
  }

  function navigateLessons() {
    setDomain("browserReveal", false);
    setChrome("workspace", lessonsWorkspace());
    setChrome("panelOpen", true);
    void refreshLessonPermissions();
    void refreshLessons();
  }

  function applyPermissionSnapshot(res: {
    prerequisites?: { screenRecording?: boolean; accessibility?: boolean };
    hint?: string;
    tccAppName?: string;
    amorAppPath?: string;
    screenRecording?: string;
    accessibility?: string;
    screenCaptureProbeOk?: boolean;
  }) {
    setDomain("lessonPermissions", {
      screenRecording: !!res.prerequisites?.screenRecording,
      accessibility: !!res.prerequisites?.accessibility,
      screenStatus: res.screenRecording || "unknown",
      accessibilityStatus: res.accessibility || "unknown",
      screenCaptureProbeOk: !!res.screenCaptureProbeOk,
    });
    if (res.tccAppName) setDomain("lessonTccAppName", res.tccAppName);
    if (res.hint) setDomain("lessonPermissionHint", res.hint);
    if (res.amorAppPath) setDomain("lessonAmorAppPath", res.amorAppPath);
  }

  function startLessonPermissionAppDrag() {
    if (!window.voiceeAgent?.startPermissionAppDrag) {
      setDomain("lessonError", "Drag helper unavailable — use Show in Finder.");
      return;
    }
    window.voiceeAgent.startPermissionAppDrag();
  }

  async function showLessonPermissionAppInFinder() {
    if (!window.voiceeAgent?.showPermissionAppInFinder) {
      setDomain("lessonError", "Finder reveal is unavailable in this build.");
      return;
    }
    try {
      const res = await window.voiceeAgent.showPermissionAppInFinder();
      applyPermissionSnapshot(res);
    } catch (err) {
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
    }
  }

  async function refreshLessonPermissions() {
    if (!window.voiceeAgent?.getPermissions) return;
    try {
      const res = await window.voiceeAgent.getPermissions();
      applyPermissionSnapshot(res);
    } catch {
      // Keep last known state.
    }
  }

  async function requestLessonPermission(
    permission: "screen-recording" | "accessibility",
  ) {
    if (!window.voiceeAgent?.requestPermission) return;
    try {
      const res = await window.voiceeAgent.requestPermission({ permission });
      applyPermissionSnapshot(res);
      // Re-check after the user returns from System Settings.
      window.setTimeout(() => {
        void refreshLessonPermissions();
      }, 1500);
    } catch (err) {
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
    }
  }

  function navigateExecutor(id: string) {
    if (isNavigatorId(id)) {
      navigateBrowser();
      return;
    }
    if (isLessonsId(id)) {
      navigateLessons();
      return;
    }
    navigateBot(id);
  }

  async function refreshLessons() {
    if (!window.voiceeAgent?.lessonRefresh && !window.voiceeAgent?.lessonList) return;
    try {
      const res = await (window.voiceeAgent.lessonRefresh?.() || window.voiceeAgent.lessonList());
      setDomain("lessonCatalog", (res.lessons || []) as CatalogLesson[]);
      if (res.source === "hub") {
        setDomain("lessonPendingUpload", false);
        if (getDomain().lessonCapture === "error") setDomain("lessonCapture", "idle");
        setDomain("lessonError", null);
      } else if ("error" in res && res.error) {
        setDomain("lessonError", String(res.error));
      }
    } catch (err) {
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
    }
  }

  async function startLesson() {
    if (!window.voiceeAgent?.lessonStart) {
      setDomain("lessonError", "Lesson capture is unavailable in this build.");
      return;
    }
    if (getDomain().lessonCapture === "recording" || getDomain().lessonCapture === "saving") return;
    await refreshLessonPermissions();
    if (!getDomain().lessonPermissions.screenRecording || !getDomain().lessonPermissions.accessibility) {
      // Re-read after refresh — state above may be stale in this closure.
      const latest = await window.voiceeAgent.getPermissions?.();
      const ready =
        !!latest?.prerequisites?.screenRecording && !!latest?.prerequisites?.accessibility;
      if (!ready) {
        setDomain("lessonError", "Grant Screen Recording and Accessibility before starting.");
        return;
      }
    }
    setDomain("lessonError", null);
    setDomain("lessonPendingUpload", false);
    setDomain("lastLesson", null);
    try {
      const status = await window.voiceeAgent.lessonStart({ title: getDomain().lessonTitle });
      setDomain("lessonCapture", "recording");
      setDomain("activeLessonId", status.lessonId);
      setDomain("lessonElapsedMs", status.elapsedMs);
      setDomain("lessonEventCount", status.eventCount);
      setLessonsExecutorStatus("running", "Recording desktop demonstration…");
    } catch (err) {
      setDomain("lessonCapture", "error");
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
      setLessonsExecutorStatus("failed", "Could not start lesson.");
    }
  }

  async function runLesson(lessonId: string, values?: Record<string, string>) {
    if (!window.voiceeAgent?.lessonRun) {
      setDomain("lessonError", "Lesson run is unavailable in this build.");
      return;
    }
    if (getDomain().lessonCapture === "recording" || getDomain().lessonCapture === "saving") return;
    await refreshLessonPermissions();
    const perms = await window.voiceeAgent.getPermissions?.();
    if (
      !perms?.prerequisites?.screenRecording ||
      !perms?.prerequisites?.accessibility
    ) {
      setDomain("lessonError", "Grant Screen Recording and Accessibility to Amor.app before running a lesson.");
      return;
    }
    if (window.companion?.getLlmSettings) {
      const llm = await window.companion.getLlmSettings();
      if (!llm.configured) {
        setDomain("lessonError", "Configure a model in Settings (API key + model id) before running a lesson.");
        return;
      }
    }
    setDomain("lessonError", null);
    setDomain("runningLessonId", lessonId);
    setLessonsExecutorStatus("running", "Running lesson on desktop…");
    const unsub = window.voiceeAgent.onLessonRunProgress?.((progress) => {
      if (progress.lessonId !== lessonId) return;
      if (progress.phase === "running") {
        setLessonsExecutorStatus(
          "running",
          progress.message || "Running lesson on desktop…",
        );
      }
    });
    try {
      console.info("[lesson-run] starting Amor-native run", { lessonId });
      const result = await window.voiceeAgent.lessonRun({ lessonId, values });
      if (result.cancelled) {
        setLessonsExecutorStatus("idle", "Lesson run cancelled.");
        return;
      }
      if (!result.ok) {
        throw new Error(result.message || "Lesson run failed.");
      }
      setDomain("lessonError", null);
      setLessonsExecutorStatus(
        "completed",
        result.message || `Lesson finished (${result.steps} steps).`,
      );
    } catch (err) {
      console.error("[lesson-run] failed", err);
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
      setLessonsExecutorStatus("failed", "Lesson run failed.");
    } finally {
      unsub?.();
      setDomain("runningLessonId", null);
    }
  }

  async function cancelLessonRun() {
    if (!window.voiceeAgent?.lessonCancelRun) return;
    try {
      await window.voiceeAgent.lessonCancelRun();
      setLessonsExecutorStatus("idle", "Cancelling lesson run…");
    } catch (err) {
      console.warn("[lesson-run] cancel failed", err);
    }
  }

  async function stopLesson() {
    if (!window.voiceeAgent?.lessonStop) return;
    setDomain("lessonCapture", "saving");
    setLessonsExecutorStatus("running", "Saving lesson to hub…");
    try {
      const res = await window.voiceeAgent.lessonStop();
      if (res.lesson) setDomain("lastLesson", res.lesson as Lesson);
      if (res.ok && res.catalog) {
        const catalog = res.catalog as CatalogLesson;
        setDomain("lessonCatalog", (prev) => {
          const rest = prev.filter((l) => l.id !== catalog.id);
          return [catalog, ...rest];
        });
        setDomain("lessonPendingUpload", false);
        setDomain("lessonCapture", "idle");
        setDomain("activeLessonId", null);
        setLessonsExecutorStatus("completed", `Saved “${res.title || getDomain().lessonTitle}”.`);
      } else {
        setDomain("lessonPendingUpload", true);
        setDomain("lessonCapture", "error");
        setDomain("lessonError", res.error || "Hub upload failed.");
        setLessonsExecutorStatus("failed", res.error || "Hub upload failed.");
      }
    } catch (err) {
      setDomain("lessonCapture", "error");
      setDomain("lessonPendingUpload", true);
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
      setLessonsExecutorStatus("failed", "Stop/save failed.");
    }
  }

  async function discardLesson() {
    if (!window.voiceeAgent?.lessonDiscard) return;
    const id = getDomain().activeLessonId;
    try {
      await window.voiceeAgent.lessonDiscard(id ? { lessonId: id } : undefined);
      if (id) {
        setDomain("lessonCatalog", (prev) => prev.filter((l) => l.id !== id));
      }
      setDomain("lessonCapture", "idle");
      setDomain("activeLessonId", null);
      setDomain("lessonElapsedMs", 0);
      setDomain("lessonEventCount", 0);
      setDomain("lessonPendingUpload", false);
      setDomain("lessonError", null);
      setLessonsExecutorStatus("idle", "Lesson discarded.");
    } catch (err) {
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
    }
  }

  async function addLessonMarker() {
    if (!window.voiceeAgent?.lessonMarker || getDomain().lessonCapture !== "recording") return;
    try {
      await window.voiceeAgent.lessonMarker({ note: "this value changes" });
      setLessonsExecutorStatus("running", "Marker: this value changes");
    } catch (err) {
      setDomain("lessonError", err instanceof Error ? err.message : String(err));
    }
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
      const taken = occupiedAgentColors(getDomain().bots, input.botId);
      if (taken.includes(input.avatarColor) || isReservedAgentColor(input.avatarColor)) {
        setDomain("error", "That color is already used by another agent.");
        return null;
      }
    }
    try {
      const target = getDomain().bots.find((b) => b.id === input.botId);
      const updated = await updateBotCloudFirst(clientRef.current, localBotOps(), {
        ...input,
        isHub: target ? isHubBot(target) : false,
      });
      if (updated) {
        setDomain("bots", (prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      }
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        getDomain().mainBotId,
      );
      setDomain("bots", listed);
      return listed.find((b) => b.id === input.botId) || updated || null;
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
      return null;
    }
  }

  async function deleteBot(botId: string) {
    if (!window.voiceeAgent?.deleteBot) return;
    const target = getDomain().bots.find((b) => b.id === botId);
    if (target && isHubBot(target)) {
      setDomain("error", "The hub agent cannot be deleted.");
      return;
    }
    try {
      await deleteBotCloudFirst(clientRef.current, localBotOps(), botId);
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        getDomain().mainBotId,
      );
      setDomain("bots", listed);
      if (getDomain().activeBotId === botId) {
        setDomain("activeBotId", getDomain().mainBotId);
      }
      const workspace = getChrome().workspace;
      if (workspace.type === "agent" && workspace.botId === botId) {
        navigateHome();
      }
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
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
    setDomain("createBusy", true);
    try {
      const siblingColors = occupiedAgentColors(getDomain().bots);
      const avatarColor =
        input.avatarColor &&
        !isReservedAgentColor(input.avatarColor) &&
        !siblingColors.includes(input.avatarColor)
          ? input.avatarColor
          : pickNextAgentColor(siblingColors);
      const bot = await createBotCloudFirst(clientRef.current, localBotOps(), {
        name: input.name,
        role: input.role,
        description: input.description,
        avatarColor,
      });
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        getDomain().mainBotId,
      );
      setDomain("bots", listed);
      return listed.find((b) => b.id === bot.id) || bot;
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setDomain("createBusy", false);
    }
  }

  async function createBot() {
    if (!window.voiceeAgent?.createBot) return;
    setDomain("createBusy", true);
    try {
      const avatarColor = pickNextAgentColor(occupiedAgentColors(getDomain().bots));
      const bot = await createBotCloudFirst(clientRef.current, localBotOps(), {
        name: "New agent",
        role: "New teammate",
        avatarColor,
      });
      const listed = await syncDistinctBotColors(
        normalizeBotList(await window.voiceeAgent.listBots()),
        getDomain().mainBotId,
      );
      setDomain("bots", listed);
      navigateBot(bot.id);
    } catch (err) {
      setDomain("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDomain("createBusy", false);
    }
  }

  function navigateAgents() {
    setChrome("workspace", agentsWorkspace());
    setChrome("panelOpen", true);
  }

  const actions = {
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
    openCrmRecord,
    pickCrmCandidate,
    showNavigatorTab,
    setNavigatorSide,
    editNewClientField,
    saveNewClient,
    toggleCallChange,
    editCallChange,
    setCallNote,
    setCallTask,
    saveCall,
    keepCallInAmor,
    revealCallData,
    navigateLessons,
    navigateExecutor,
    startLesson,
    stopLesson,
    discardLesson,
    addLessonMarker,
    refreshLessons,
    runLesson,
    cancelLessonRun,
    refreshLessonPermissions,
    requestLessonPermission,
    startLessonPermissionAppDrag,
    showLessonPermissionAppInFinder,
    createBot,
    createSpecialistBot,
    updateBot,
    deleteBot,
    pushChat,
    setTab: (value: TabId) => setDomain("tab", value),
    setSpeakReplies: (value: boolean | ((prev: boolean) => boolean)) =>
      setDomain("speakReplies", value),
    setConsentDismissed: (value: boolean | ((prev: boolean) => boolean)) =>
      setDomain("consentDismissed", value),
    setLessonTitle: (value: string) => setDomain("lessonTitle", value),
    setWorkspace: (value: WorkspaceView | ((prev: WorkspaceView) => WorkspaceView)) =>
      setChrome("workspace", value),
    chatEndRef,
  };
  setCompanionActions(actions);

  return {
    backendURL: getDomain().backendURL,
    apiToken: getDomain().apiToken,
    mediaStatus: getDomain().mediaStatus,
    audioAdapter: getDomain().audioAdapter,
    backendOK: getDomain().backendOK,
    wsOK: getDomain().wsOK,
    presentation: getChrome().presentation,
    workspace: getChrome().workspace,
    setWorkspace: (value: WorkspaceView | ((prev: WorkspaceView) => WorkspaceView)) =>
      setChrome("workspace", value),
    listening: getDomain().listening,
    call: getDomain().call,
    terminalCall: getDomain().terminalCall,
    tab: getDomain().tab,
    setTab: (value: TabId) => setDomain("tab", value),
    lines: getDomain().lines,
    chat: getDomain().chat,
    agentState: getDomain().agentState,
    agentReply: getDomain().agentReply,
    browserProgress: getDomain().browserProgress,
    txState: getDomain().txState,
    insights: getDomain().insights,
    quotes: getDomain().quotes,
    compare: getDomain().compare,
    ptt: getDomain().ptt,
    busy: getDomain().busy,
    error: getDomain().error,
    speakReplies: getDomain().speakReplies,
    setSpeakReplies: (value: boolean | ((prev: boolean) => boolean)) =>
      setDomain("speakReplies", value),
    panelOpen: getChrome().panelOpen,
    profile: getDomain().profile,
    crmGather: getDomain().crmGather,
    brokerQuoteNumber: getDomain().brokerQuoteNumber,
    bots: getDomain().bots,
    mainBotId: getDomain().mainBotId,
    mainBot: getDomain().mainBot,
    subBots: getDomain().subBots,
    activeBotId: getDomain().activeBotId,
    activeTurnId: getDomain().activeTurnId,
    botStatuses: getDomain().botStatuses,
    browserTabs: getDomain().browserTabs,
    browserReveal: getDomain().browserReveal,
    browserAgentStatus: getDomain().browserAgentStatus,
    executors: getDomain().executors,
    navigatorAgent: getDomain().navigatorAgent,
    lessonCapture: getDomain().lessonCapture,
    lessonCatalog: getDomain().lessonCatalog,
    lessonPermissions: getDomain().lessonPermissions,
    lessonPermissionHint: getDomain().lessonPermissionHint,
    lessonTccAppName: getDomain().lessonTccAppName,
    lessonAmorAppPath: getDomain().lessonAmorAppPath,
    runningLessonId: getDomain().runningLessonId,
    lessonTitle: getDomain().lessonTitle,
    setLessonTitle: (value: string) => setDomain("lessonTitle", value),
    activeLessonId: getDomain().activeLessonId,
    lessonElapsedMs: getDomain().lessonElapsedMs,
    lessonEventCount: getDomain().lessonEventCount,
    lastLesson: getDomain().lastLesson,
    lessonError: getDomain().lessonError,
    lessonPendingUpload: getDomain().lessonPendingUpload,
    fullAccessWarning: getDomain().fullAccessWarning,
    consentDismissed: getDomain().consentDismissed,
    setConsentDismissed: (value: boolean | ((prev: boolean) => boolean)) =>
      setDomain("consentDismissed", value),
    createBusy: getDomain().createBusy,
    chatEndRef,
    callActive: getDomain().callActive,
    browserHostActive: getDomain().browserHostActive,
    browserVisible: getDomain().browserVisible,
    speech,
    durationStartMs: getDomain().durationStartMs,
    durationEndMs: getDomain().durationEndMs,
    commandTargetBotId: getDomain().commandTargetBotId,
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
    openCrmRecord,
    pickCrmCandidate,
    showNavigatorTab,
    setNavigatorSide,
    editNewClientField,
    saveNewClient,
    toggleCallChange,
    editCallChange,
    setCallNote,
    setCallTask,
    saveCall,
    keepCallInAmor,
    revealCallData,
    navigateLessons,
    navigateExecutor,
    startLesson,
    stopLesson,
    discardLesson,
    addLessonMarker,
    refreshLessons,
    runLesson,
    cancelLessonRun,
    refreshLessonPermissions,
    requestLessonPermission,
    startLessonPermissionAppDrag,
    showLessonPermissionAppInFinder,
    createBot,
    createSpecialistBot,
    updateBot,
    deleteBot,
    pushChat,
  };
}

export type CompanionSession = ReturnType<typeof useCompanionSession>;
