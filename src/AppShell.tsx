import { memo, useCallback, useEffect, useMemo } from "react";
import { CompanionAvatar, moodFromAgent } from "./components/CompanionAvatar";
import { CommandInput } from "./components/commands/CommandInput";
import { HomeWorkspace, resolveHomePriorities, timeOfDayGreeting } from "./components/home/HomeWorkspace";
import type { QuickAction, QuickActionId } from "./components/home/QuickActions";
import { AgentToolbar } from "./components/shell/AgentToolbar";
import { ApplicationHeader } from "./components/shell/ApplicationHeader";
import { ApplicationShell } from "./components/shell/ApplicationShell";
import { TypingBubble } from "./components/chat/TypingBubble";
import { RichMessage } from "./components/RichMessage";
import { StreamingReplyBubble } from "./hotui/StreamingReplyBubble";
import { useStreamingReply } from "./hotui/streamingReplyStore";
import { useChrome } from "./chrome";
import { useCompanionActions, useDomain } from "./domain";
import { useFloatDrag } from "./hooks/useFloatDrag";
import { CallDurationLabel, setComposerDraft } from "./hotui";
import { windowSizeFor } from "./machines/presentation";
import { NavigatorSidePanel } from "./components/NavigatorSidePanel";
import { headerStatusMessage } from "./state/headerStatus";
import { chatSpeakerLabel, visibleChatTurns } from "./state/chatVisibility";
import { LESSONS_ID, mergeExecutionToolbar, NAVIGATOR_ID } from "./state/executionAgents";
import { occupiedAgentColors } from "./state/openBotBots";
import { LessonsWorkspace } from "./workspaces/LessonsWorkspace";
import { AgentWorkspace } from "./workspaces/AgentWorkspace";
import { AgentsWorkspace } from "./workspaces/AgentsWorkspace";
import { BrowserWorkspace } from "./workspaces/BrowserWorkspace";
import { CallsWorkspace } from "./workspaces/CallsWorkspace";
import { PostCallWorkspace } from "./workspaces/PostCallWorkspace";
import { SettingsWorkspace } from "./workspaces/SettingsWorkspace";
import type { ThemePreference } from "./theme/theme";

const QUICK_ACTIONS: QuickAction[] = [
  {
    id: "open_web",
    label: "Open a website",
    description: "Ask Amor to open a URL",
    enabled: true,
  },
  {
    id: "search",
    label: "Ask Amor",
    description: "Send a natural-language command",
    enabled: true,
  },
];

function useAvatarMood(viewingNavigator: boolean) {
  const listening = useDomain(
    (s) => s.speechState === "listening" || s.listening,
  );
  const busy = useDomain((s) => s.busy);
  const agentState = useDomain((s) => s.agentState);
  const browserHostActive = useDomain((s) => s.browserHostActive);
  const browserOwnsBackground = viewingNavigator && browserHostActive;
  const showMainBusy = busy && !browserOwnsBackground;
  return moodFromAgent({ listening, busy: showMainBusy, agentState });
}

function CommandSlot({
  workspaceType,
  callActive,
  panelOpen,
  autoFocusHome,
}: {
  workspaceType: Parameters<typeof CommandInput>[0]["workspaceType"];
  callActive: boolean;
  panelOpen: boolean;
  autoFocusHome: boolean;
}) {
  const actions = useCompanionActions();
  const busy = useDomain((s) => s.busy);
  const speechState = useDomain((s) => s.speechState);
  const speechSupported = useDomain((s) => s.speechSupported);
  const commandTargetBotId = useDomain((s) => s.commandTargetBotId);

  return (
    <CommandInput
      workspaceType={workspaceType}
      onSubmit={(text) => void actions.runCommand(text, commandTargetBotId)}
      busy={busy}
      onCancel={() => void actions.interruptAgent()}
      voiceListening={speechState === "listening"}
      voiceSupported={speechSupported}
      onVoiceToggle={actions.toggleVoice}
      callActive={callActive}
      autoFocus={autoFocusHome && panelOpen && workspaceType === "home"}
    />
  );
}

const FloatBuddy = memo(function FloatBuddy() {
  const actions = useCompanionActions();
  const mood = useAvatarMood(false);
  const floatDrag = useFloatDrag(actions.openPanel);

  return (
    <div className="shell shell-float">
      <div
        className="float-hit"
        role="button"
        tabIndex={0}
        aria-label="Amor avatar. Drag to move, click to open."
        title="Drag to move · Click to open"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            actions.openPanel();
          }
        }}
        {...floatDrag}
      >
        <CompanionAvatar mood={mood} size="lg" />
      </div>
    </div>
  );
});

const HeaderBound = memo(function HeaderBound() {
  const actions = useCompanionActions();
  const workspaceType = useChrome((s) => s.workspace.type);
  const viewingNavigator = workspaceType === "browser";
  const backendOK = useDomain((s) => s.backendOK);
  const wsOK = useDomain((s) => s.wsOK);
  const mediaStatus = useDomain((s) => s.mediaStatus);
  const audioAdapter = useDomain((s) => s.audioAdapter);
  const callActive = useDomain((s) => s.callActive);
  const listening = useDomain(
    (s) => s.speechState === "listening" || s.listening,
  );
  const busy = useDomain((s) => s.busy);
  const browserHostActive = useDomain((s) => s.browserHostActive);
  const browserNavigating = useDomain(
    (s) =>
      viewingNavigator && s.browserProgress?.phase === "navigating",
  );
  const activeTurnId = useDomain((s) => s.activeTurnId);
  const showMainBusy = busy && !(viewingNavigator && browserHostActive);

  const statusMessage = headerStatusMessage({
    backendOK,
    callActive,
    listening,
    busy: showMainBusy,
    browserNavigating,
  });

  return (
    <ApplicationHeader
      statusMessage={statusMessage}
      backendOK={backendOK}
      wsOK={wsOK}
      mediaStatus={mediaStatus}
      audioAdapter={audioAdapter}
      callActive={callActive}
      showCallChip={workspaceType !== "calls"}
      listening={listening}
      busy={showMainBusy}
      activeTurnId={activeTurnId}
      onInterrupt={() => void actions.interruptAgent()}
      onCollapse={actions.collapseToAvatar}
      onReturnToCall={actions.navigateCalls}
    />
  );
});

const ToolbarBound = memo(function ToolbarBound() {
  const actions = useCompanionActions();
  const workspace = useChrome((s) => s.workspace);
  const mainBot = useDomain((s) => s.mainBot);
  const subBots = useDomain((s) => s.subBots);
  const executors = useDomain((s) => s.executors);
  const activeBotId = useDomain((s) => s.activeBotId);
  const callActive = useDomain((s) => s.callActive);
  const botStatuses = useDomain((s) => s.botStatuses);
  const navigatorAgent = useDomain((s) => s.navigatorAgent);
  const browserAgentStatus = useDomain((s) => s.browserAgentStatus);
  const lessonCapture = useDomain((s) => s.lessonCapture);
  const createBusy = useDomain((s) => s.createBusy);
  const mood = useAvatarMood(workspace.type === "browser");

  const toolbarSubs = useMemo(
    () => mergeExecutionToolbar(executors, subBots),
    [executors, subBots],
  );

  const toolbarStatuses = useMemo(
    () => ({
      ...botStatuses,
      ...(navigatorAgent ? { [NAVIGATOR_ID]: browserAgentStatus } : {}),
      [LESSONS_ID]:
        lessonCapture === "recording" || lessonCapture === "saving"
          ? "running"
          : lessonCapture === "error"
            ? "failed"
            : botStatuses[LESSONS_ID] || "idle",
    }),
    [botStatuses, navigatorAgent, browserAgentStatus, lessonCapture],
  );

  return (
    <AgentToolbar
      mainBot={mainBot}
      subBots={toolbarSubs}
      selectedBotId={workspace.type === "agent" ? workspace.botId : activeBotId}
      homeSelected={workspace.type === "home"}
      settingsSelected={workspace.type === "settings"}
      browserSelected={workspace.type === "browser"}
      lessonsSelected={workspace.type === "lessons"}
      callsSelected={workspace.type === "calls"}
      callActive={callActive}
      botStatuses={toolbarStatuses}
      mainMood={mood}
      onSelectHome={actions.navigateHome}
      onSelectBot={actions.navigateExecutor}
      onSelectBrowser={actions.navigateBrowser}
      onSelectLessons={actions.navigateLessons}
      onSelectCalls={actions.navigateCalls}
      onSelectSettings={actions.navigateSettings}
      onCreateBot={() => void actions.createBot()}
      createBusy={createBusy}
    />
  );
});

const BannerBound = memo(function BannerBound() {
  const backendOK = useDomain((s) => s.backendOK);
  const backendURL = useDomain((s) => s.backendURL);
  if (backendOK !== false) return null;
  return (
    <div className="banner no-drag">
      Voicee Go unreachable at {backendURL}. Start intact backend (
      <code>cd app/voicee && make dev</code>) or set <code>VOICEE_SPAWN_BACKEND=1</code>.
    </div>
  );
});

const HomePane = memo(function HomePane() {
  const actions = useCompanionActions();
  const panelOpen = useChrome((s) => s.panelOpen);
  const chat = useDomain((s) => s.chat);
  const busy = useDomain((s) => s.busy);
  const error = useDomain((s) => s.error);
  const speechError = useDomain((s) => s.speechError);
  const speechSupported = useDomain((s) => s.speechSupported);
  const agentState = useDomain((s) => s.agentState);
  const callActive = useDomain((s) => s.callActive);
  const commandTargetBotId = useDomain((s) => s.commandTargetBotId);
  const priorities = useMemo(() => resolveHomePriorities(), []);

  const streaming = useStreamingReply();
  const showHubTyping =
    busy &&
    (agentState === "thinking" ||
      agentState === "speaking" ||
      agentState === "tool_calling") &&
    !(streaming.active && streaming.text);

  const onQuickAction = useCallback(
    (id: QuickActionId) => {
      switch (id) {
        case "open_web":
          void actions.runCommand("open https://example.com", commandTargetBotId);
          break;
        case "search":
          setComposerDraft("status");
          break;
        default: {
          const _exhaustive: never = id;
          return _exhaustive;
        }
      }
    },
    [actions, commandTargetBotId],
  );

  const hubChatStrip = (
    <div className="chat chat-compact chat-rich" aria-live="polite">
      {visibleChatTurns(chat).map((m) => (
        <div key={m.key} className={`bubble ${m.role === "system" ? "agent" : m.role}`}>
          <div className="who">{chatSpeakerLabel(m.role)}</div>
          <RichMessage text={m.text} rich={m.role === "agent"} />
        </div>
      ))}
      <StreamingReplyBubble who="AMOR" />
      {showHubTyping ? <TypingBubble /> : null}
      <div
        ref={(node) => {
          actions.chatEndRef.current = node;
        }}
      />
    </div>
  );

  return (
    <>
      <HomeWorkspace
        greeting={timeOfDayGreeting()}
        focusLine="Here is your focus for today."
        priorities={priorities.items}
        prioritiesConfigured={priorities.configured}
        quickActions={QUICK_ACTIONS}
        onQuickAction={onQuickAction}
        busy={busy}
        commandSlot={
          <CommandSlot
            workspaceType="home"
            callActive={callActive}
            panelOpen={panelOpen}
            autoFocusHome
          />
        }
        chatSlot={hubChatStrip}
        error={error || speechError}
      />
      {!speechSupported ? (
        <div className="sub no-drag">Speech recognition unavailable — use text or chips.</div>
      ) : null}
    </>
  );
});

const CallsPane = memo(function CallsPane() {
  const actions = useCompanionActions();
  const panelOpen = useChrome((s) => s.panelOpen);
  const call = useDomain((s) => s.call);
  const terminalCall = useDomain((s) => s.terminalCall);
  const lines = useDomain((s) => s.lines);
  const profile = useDomain((s) => s.profile);
  const ptt = useDomain((s) => s.ptt);
  const busy = useDomain((s) => s.busy);
  const txState = useDomain((s) => s.txState);
  const agentReply = useDomain((s) => s.agentReply);
  const agentState = useDomain((s) => s.agentState);
  const tab = useDomain((s) => s.tab);
  const insights = useDomain((s) => s.insights);
  const quotes = useDomain((s) => s.quotes);
  const compare = useDomain((s) => s.compare);
  const crmGather = useDomain((s) => s.crmGather);
  const brokerQuoteNumber = useDomain((s) => s.brokerQuoteNumber);
  const error = useDomain((s) => s.error);
  const speechError = useDomain((s) => s.speechError);
  const callActive = useDomain((s) => s.callActive);
  const durationStartMs = useDomain((s) => s.durationStartMs);
  const durationEndMs = useDomain((s) => s.durationEndMs);

  const durationLabel = (
    <CallDurationLabel
      startMs={durationStartMs}
      endMs={durationEndMs}
      ticking={call?.state === "ESTABLISHED"}
      placeholder="00:00"
      clock
    />
  );

  return (
    <CallsWorkspace
      call={call}
      terminalCall={terminalCall}
      lines={lines}
      profile={profile}
      durationLabel={durationLabel}
      muted={!!call?.muted}
      ptt={ptt}
      busy={busy}
      txState={txState}
      agentReply={agentReply}
      agentState={agentState}
      tab={tab}
      onTab={actions.setTab}
      insights={insights}
      quotes={quotes}
      compare={compare}
      crmGather={crmGather}
      brokerQuoteNumber={brokerQuoteNumber}
      composer={
        <CommandSlot
          workspaceType="calls"
          callActive={callActive}
          panelOpen={panelOpen}
          autoFocusHome={false}
        />
      }
      error={error || speechError}
      onDial={(phone) => void actions.runCommand(`call ${phone}`)}
      onMute={() => void actions.toggleMute()}
      onHangup={() => void actions.hangup()}
      onPTTStart={() => void actions.togglePTT(true)}
      onPTTEnd={() => void actions.togglePTT(false)}
      onDismissEnded={actions.dismissEndedCall}
    />
  );
});

const BrowserPane = memo(function BrowserPane() {
  const actions = useCompanionActions();
  const panelOpen = useChrome((s) => s.panelOpen);
  const browserProgress = useDomain((s) => s.browserProgress);
  const browserTabs = useDomain((s) => s.browserTabs);
  const browserAgentStatus = useDomain((s) => s.browserAgentStatus);
  const browserHostActive = useDomain((s) => s.browserHostActive);
  const navigatorAgent = useDomain((s) => s.navigatorAgent);
  const error = useDomain((s) => s.error);
  const agentReply = useDomain((s) => s.agentReply);
  const callActive = useDomain((s) => s.callActive);

  return (
    <BrowserWorkspace
      urlHint={browserProgress?.url || browserTabs[0]?.url || "Browser session"}
      status={browserAgentStatus}
      hostActive={browserHostActive}
      log={navigatorAgent?.log || []}
      chatEndRef={actions.chatEndRef}
      composer={
        <CommandSlot
          workspaceType="browser"
          callActive={callActive}
          panelOpen={panelOpen}
          autoFocusHome={false}
        />
      }
      error={error}
      liveReply={agentReply}
    />
  );
});

const LessonsPane = memo(function LessonsPane() {
  const actions = useCompanionActions();
  const catalog = useDomain((s) => s.lessonCatalog);
  const capture = useDomain((s) => s.lessonCapture);
  const activeLessonId = useDomain((s) => s.activeLessonId);
  const title = useDomain((s) => s.lessonTitle);
  const elapsedMs = useDomain((s) => s.lessonElapsedMs);
  const eventCount = useDomain((s) => s.lessonEventCount);
  const lastLesson = useDomain((s) => s.lastLesson);
  const lastError = useDomain((s) => s.lessonError);
  const pendingUpload = useDomain((s) => s.lessonPendingUpload);
  const permissions = useDomain((s) => s.lessonPermissions);
  const permissionHint = useDomain((s) => s.lessonPermissionHint);
  const tccAppName = useDomain((s) => s.lessonTccAppName);
  const amorAppPath = useDomain((s) => s.lessonAmorAppPath);
  const busy = useDomain((s) => s.busy);
  const runningLessonId = useDomain((s) => s.runningLessonId);

  return (
    <LessonsWorkspace
      catalog={catalog}
      capture={capture}
      activeLessonId={activeLessonId}
      title={title}
      onTitleChange={actions.setLessonTitle}
      elapsedMs={elapsedMs}
      eventCount={eventCount}
      lastLesson={lastLesson}
      lastError={lastError}
      pendingUpload={pendingUpload}
      permissions={permissions}
      permissionHint={permissionHint}
      tccAppName={tccAppName}
      amorAppPath={amorAppPath}
      busy={busy}
      runningLessonId={runningLessonId}
      onStart={() => void actions.startLesson()}
      onStop={() => void actions.stopLesson()}
      onDiscard={() => void actions.discardLesson()}
      onMarker={() => void actions.addLessonMarker()}
      onRefresh={() => void actions.refreshLessons()}
      onRun={(id, values) => void actions.runLesson(id, values)}
      onCancelRun={() => void actions.cancelLessonRun()}
      onRequestScreenRecording={() =>
        void actions.requestLessonPermission("screen-recording")
      }
      onRequestAccessibility={() =>
        void actions.requestLessonPermission("accessibility")
      }
      onShowPermissionAppInFinder={() => void actions.showLessonPermissionAppInFinder()}
      onRecheckPermissions={() => void actions.refreshLessonPermissions()}
    />
  );
});

const AgentPane = memo(function AgentPane({ botId }: { botId: string }) {
  const actions = useCompanionActions();
  const panelOpen = useChrome((s) => s.panelOpen);
  const bots = useDomain((s) => s.bots);
  const mainBot = useDomain((s) => s.mainBot);
  const botStatuses = useDomain((s) => s.botStatuses);
  const agentReply = useDomain((s) => s.agentReply);
  const chat = useDomain((s) => s.chat);
  const error = useDomain((s) => s.error);
  const busy = useDomain((s) => s.busy);
  const commandTargetBotId = useDomain((s) => s.commandTargetBotId);
  const activeTurnId = useDomain((s) => s.activeTurnId);
  const callActive = useDomain((s) => s.callActive);
  const speechError = useDomain((s) => s.speechError);

  const resolved =
    bots.find((b) => b.id === botId) ||
    mainBot || {
      id: botId,
      name: "Amor",
      role: "OpenBot agent",
      threadId: null,
      avatarShape: "heart" as const,
      avatarColor: "blue" as const,
    };

  return (
    <>
      <AgentWorkspace
        bot={resolved}
        status={botStatuses[botId] || "idle"}
        agentReply={agentReply}
        chat={chat}
        chatEndRef={actions.chatEndRef}
        composer={
          <CommandSlot
            workspaceType="agent"
            callActive={callActive}
            panelOpen={panelOpen}
            autoFocusHome={false}
          />
        }
        error={error}
        busy={busy && commandTargetBotId === botId}
        canInterrupt={!!activeTurnId}
        onInterrupt={() => void actions.interruptAgent()}
        occupiedColors={occupiedAgentColors(bots, botId)}
        onUpdateIdentity={(input) => void actions.updateBot(input)}
      />
      {speechError ? <div className="err no-drag">Mic: {speechError}</div> : null}
    </>
  );
});

const AgentsPane = memo(function AgentsPane() {
  const actions = useCompanionActions();
  const bots = useDomain((s) => s.bots);
  const mainBotId = useDomain((s) => s.mainBotId);
  const createBusy = useDomain((s) => s.createBusy);
  const error = useDomain((s) => s.error);
  const speechError = useDomain((s) => s.speechError);

  return (
    <>
      <AgentsWorkspace
        bots={bots}
        mainBotId={mainBotId}
        busy={createBusy}
        error={error}
        onCreate={(input) => actions.createSpecialistBot(input)}
        onUpdate={(input) => actions.updateBot(input)}
        onDelete={(botId) => actions.deleteBot(botId)}
        onOpenChat={(botId) => actions.navigateBot(botId)}
      />
      {speechError ? <div className="err no-drag">Mic: {speechError}</div> : null}
    </>
  );
});

const SettingsPane = memo(function SettingsPane({
  themePreference,
  onCycleTheme,
}: {
  themePreference: ThemePreference;
  onCycleTheme: () => void;
}) {
  const actions = useCompanionActions();
  const speakReplies = useDomain((s) => s.speakReplies);
  const backendURL = useDomain((s) => s.backendURL);
  const backendOK = useDomain((s) => s.backendOK);
  const wsOK = useDomain((s) => s.wsOK);
  const audioAdapter = useDomain((s) => s.audioAdapter);
  const fullAccessWarning = useDomain((s) => s.fullAccessWarning);
  const speechError = useDomain((s) => s.speechError);

  return (
    <>
      <SettingsWorkspace
        themePreference={themePreference}
        onCycleTheme={onCycleTheme}
        speakReplies={speakReplies}
        onToggleSpeak={() => actions.setSpeakReplies((v) => !v)}
        backendURL={backendURL}
        backendOK={backendOK}
        wsOK={wsOK}
        audioAdapter={audioAdapter}
        fullAccessWarning={fullAccessWarning}
        onManageAgents={actions.navigateAgents}
      />
      {speechError ? <div className="err no-drag">Mic: {speechError}</div> : null}
    </>
  );
});

const PostCallPane = memo(function PostCallPane() {
  const actions = useCompanionActions();
  const panelOpen = useChrome((s) => s.panelOpen);
  const terminalCall = useDomain((s) => s.terminalCall);
  const profile = useDomain((s) => s.profile);
  const lines = useDomain((s) => s.lines);
  const insights = useDomain((s) => s.insights);
  const quotes = useDomain((s) => s.quotes);
  const compare = useDomain((s) => s.compare);
  const callActive = useDomain((s) => s.callActive);
  const speechError = useDomain((s) => s.speechError);

  if (!terminalCall) {
    return <div className="sub no-drag">No post-call summary.</div>;
  }

  return (
    <>
      <PostCallWorkspace
        terminalCall={terminalCall}
        profile={profile}
        lines={lines}
        insights={insights}
        quotes={quotes}
        compare={compare}
        composer={
          <CommandSlot
            workspaceType="post_call"
            callActive={callActive}
            panelOpen={panelOpen}
            autoFocusHome={false}
          />
        }
        onDismiss={actions.dismissPostCall}
      />
      {speechError ? <div className="err no-drag">Mic: {speechError}</div> : null}
    </>
  );
});

const WorkspaceSwitch = memo(function WorkspaceSwitch({
  themePreference,
  onCycleTheme,
}: {
  themePreference: ThemePreference;
  onCycleTheme: () => void;
}) {
  const workspace = useChrome((s) => s.workspace);
  switch (workspace.type) {
    case "home":
      return <HomePane />;
    case "calls":
      return <CallsPane />;
    case "browser":
      return <BrowserPane />;
    case "lessons":
      return <LessonsPane />;
    case "agent":
      return <AgentPane botId={workspace.botId} />;
    case "agents":
      return <AgentsPane />;
    case "settings":
      return (
        <SettingsPane themePreference={themePreference} onCycleTheme={onCycleTheme} />
      );
    case "post_call":
      return <PostCallPane />;
    default: {
      const _exhaustive: never = workspace;
      return _exhaustive;
    }
  }
});

const PanelShell = memo(function PanelShell({
  themePreference,
  onCycleTheme,
}: {
  themePreference: ThemePreference;
  onCycleTheme: () => void;
}) {
  const workspace = useChrome((s) => s.workspace);
  const navigatorSide = useChrome((s) => s.navigatorSide);
  // Beside the call only: the Navigator screen has its own copy of the browser slot.
  const side = navigatorSide && workspace.type === "calls" ? <NavigatorSidePanel /> : null;
  return (
    <ApplicationShell
      workspace={workspace}
      side={side}
      header={<HeaderBound />}
      toolbar={<ToolbarBound />}
      banner={<BannerBound />}
    >
      <WorkspaceSwitch themePreference={themePreference} onCycleTheme={onCycleTheme} />
    </ApplicationShell>
  );
});

/**
 * Selector-driven shell. Memoized so CompanionRuntime re-renders (session hook)
 * do not rebuild the tree unless Chrome/Domain slices this view reads change.
 */
export const AppShell = memo(function AppShell({
  themePreference,
  onCycleTheme,
}: {
  themePreference: ThemePreference;
  onCycleTheme: () => void;
}) {
  const panelOpen = useChrome((s) => s.panelOpen);
  const presentation = useChrome((s) => s.presentation);
  const navigatorSide = useChrome((s) => s.navigatorSide && s.workspace.type === "calls");
  const callActive = useDomain((s) => s.callActive);
  const floatOnly = !panelOpen;

  useEffect(() => {
    document.documentElement.classList.toggle("float-chrome", floatOnly);
    document.documentElement.classList.toggle("panel-chrome", !floatOnly);
  }, [floatOnly]);

  useEffect(() => {
    const size = windowSizeFor(presentation, {
      panelOpen,
      callActive,
      navigatorSide,
    });
    const mode = floatOnly ? ("float" as const) : ("panel" as const);
    const api = window.companion;
    // Single IPC: chrome + size together (avoids clamp/order races and double hops).
    if (api?.setShell) {
      void api.setShell({ mode, width: size.width, height: size.height });
      return;
    }
    // Legacy preload fallback
    let cancelled = false;
    (async () => {
      if (floatOnly) {
        await api?.setChrome?.("float");
        if (cancelled) return;
        await api?.resize?.(size.width, size.height);
      } else {
        await api?.setChrome?.("panel");
        if (cancelled) return;
        await api?.resize?.(size.width, size.height);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [presentation, panelOpen, callActive, floatOnly, navigatorSide]);

  if (floatOnly) return <FloatBuddy />;
  return (
    <PanelShell themePreference={themePreference} onCycleTheme={onCycleTheme} />
  );
});
