import { useCallback, useEffect, useMemo, useState } from "react";
import { CompanionAvatar, moodFromAgent } from "./components/CompanionAvatar";
import { CommandInput } from "./components/commands/CommandInput";
import { HomeWorkspace, resolveHomePriorities, timeOfDayGreeting } from "./components/home/HomeWorkspace";
import type { QuickAction, QuickActionId } from "./components/home/QuickActions";
import { AgentToolbar } from "./components/shell/AgentToolbar";
import { ApplicationHeader } from "./components/shell/ApplicationHeader";
import { ApplicationShell } from "./components/shell/ApplicationShell";
import { useCompanionSession } from "./hooks/useCompanionSession";
import { useFloatDrag } from "./hooks/useFloatDrag";
import { windowSizeFor } from "./machines/presentation";
import { headerStatusMessage } from "./state/headerStatus";
import { chatSpeakerLabel, visibleChatTurns } from "./state/chatVisibility";
import { mergeExecutionToolbar, NAVIGATOR_ID } from "./state/executionAgents";
import { occupiedAgentColors } from "./state/openBotBots";
import { TypingBubble } from "./components/chat/TypingBubble";
import { RichMessage } from "./components/RichMessage";
import {
  applyTheme,
  cycleThemePreference,
  initTheme,
  syncThemeWithMain,
  type ThemePreference,
} from "./theme/theme";
import { AgentWorkspace } from "./workspaces/AgentWorkspace";
import { AgentsWorkspace } from "./workspaces/AgentsWorkspace";
import { BrowserWorkspace } from "./workspaces/BrowserWorkspace";
import { CallsWorkspace } from "./workspaces/CallsWorkspace";
import { PostCallWorkspace } from "./workspaces/PostCallWorkspace";
import { SettingsWorkspace } from "./workspaces/SettingsWorkspace";

export function App() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => initTheme());
  const session = useCompanionSession();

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

  // Float buddy whenever the panel is closed (call collapse is already blocked).
  const floatOnly = !session.panelOpen;

  useEffect(() => {
    const size = windowSizeFor(session.presentation, {
      panelOpen: session.panelOpen,
      callActive: session.callActive,
    });
    let cancelled = false;
    (async () => {
      // Resize first while still opaque enough to paint, then apply float chrome —
      // avoids a large transparent empty frame if the effect is interrupted.
      if (floatOnly) {
        await window.companion?.resize?.(size.width, size.height);
        if (cancelled) return;
        await window.companion?.setChrome?.("float");
      } else {
        await window.companion?.setChrome?.("panel");
        if (cancelled) return;
        await window.companion?.resize?.(size.width, size.height);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session.presentation, session.panelOpen, session.callActive, floatOnly]);

  const floatDrag = useFloatDrag(session.openPanel);

  // Background Navigator work must not steal Home focus or pulse the hub chrome.
  const viewingNavigator = session.workspace.type === "browser";
  const browserOwnsBackground = viewingNavigator && session.browserHostActive;
  const showMainBusy = session.busy && !browserOwnsBackground;

  const avatarMood = moodFromAgent({
    listening: session.speech.state === "listening" || session.listening,
    busy: showMainBusy,
    agentState: session.agentState,
  });

  const statusMessage = headerStatusMessage({
    backendOK: session.backendOK,
    callActive: session.callActive,
    listening: session.speech.state === "listening" || session.listening,
    busy: showMainBusy,
    browserNavigating:
      viewingNavigator && session.browserProgress?.phase === "navigating",
  });

  const toolbarSubs = useMemo(
    () => mergeExecutionToolbar(session.executors, session.subBots),
    [session.executors, session.subBots],
  );

  const toolbarStatuses = useMemo(
    () => ({
      ...session.botStatuses,
      ...(session.navigatorAgent
        ? { [NAVIGATOR_ID]: session.browserAgentStatus }
        : {}),
    }),
    [session.botStatuses, session.navigatorAgent, session.browserAgentStatus],
  );

  const showHubTyping =
    session.busy &&
    !viewingNavigator &&
    (session.agentState === "thinking" ||
      session.agentState === "speaking" ||
      session.agentState === "tool_calling");

  const hubChatStrip = (
    <div className="chat chat-compact chat-rich" aria-live="polite">
      {visibleChatTurns(session.chat).map((m) => (
        <div key={m.key} className={`bubble ${m.role === "system" ? "agent" : m.role}`}>
          <div className="who">{chatSpeakerLabel(m.role)}</div>
          <RichMessage text={m.text} rich={m.role === "agent"} />
        </div>
      ))}
      {showHubTyping ? <TypingBubble /> : null}
      <div ref={session.chatEndRef} />
    </div>
  );

  const priorities = useMemo(() => resolveHomePriorities(), []);

  const quickActions: QuickAction[] = useMemo(
    () => [
      {
        id: "open_web",
        label: "Open a website",
        description: "Ask Brokee to open a URL",
        enabled: true,
      },
      {
        id: "search",
        label: "Ask Brokee",
        description: "Send a natural-language command",
        enabled: true,
      },
    ],
    [],
  );

  const onQuickAction = useCallback(
    (id: QuickActionId) => {
      switch (id) {
        case "open_web":
          void session.runCommand("open https://example.com", session.commandTargetBotId);
          break;
        case "search":
          session.setCommand("status");
          break;
        default: {
          const _exhaustive: never = id;
          return _exhaustive;
        }
      }
    },
    [session],
  );

  const commandInput = (
    <CommandInput
      workspaceType={session.workspace.type}
      value={session.command}
      onChange={session.setCommand}
      onSubmit={(text) => void session.runCommand(text, session.commandTargetBotId)}
      busy={session.busy}
      onCancel={() => void session.interruptAgent()}
      voiceListening={session.speech.state === "listening"}
      voiceSupported={session.speech.supported}
      onVoiceToggle={session.toggleVoice}
      callActive={session.callActive}
      autoFocus={session.panelOpen && session.workspace.type === "home"}
    />
  );

  if (floatOnly) {
    return (
      <div className="shell shell-float">
        <div
          className="float-hit"
          role="button"
          tabIndex={0}
          aria-label="Brokee avatar. Drag to move, click to open."
          title="Drag to move · Click to open"
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              session.openPanel();
            }
          }}
          {...floatDrag}
        >
          <CompanionAvatar mood={avatarMood} size="lg" />
        </div>
      </div>
    );
  }

  const header = (
    <ApplicationHeader
      statusMessage={statusMessage}
      backendOK={session.backendOK}
      wsOK={session.wsOK}
      mediaStatus={session.mediaStatus}
      audioAdapter={session.audioAdapter}
      callActive={session.callActive}
      listening={session.speech.state === "listening" || session.listening}
      busy={showMainBusy}
      activeTurnId={session.activeTurnId}
      onInterrupt={() => void session.interruptAgent()}
      onCollapse={session.collapseToAvatar}
      onReturnToCall={session.navigateCalls}
    />
  );

  const toolbar = (
    <AgentToolbar
      mainBot={session.mainBot}
      subBots={toolbarSubs}
      selectedBotId={
        session.workspace.type === "agent" ? session.workspace.botId : session.activeBotId
      }
      homeSelected={session.workspace.type === "home"}
      settingsSelected={session.workspace.type === "settings"}
      browserSelected={session.workspace.type === "browser"}
      callsSelected={session.workspace.type === "calls"}
      callActive={session.callActive}
      botStatuses={toolbarStatuses}
      mainMood={avatarMood}
      onSelectHome={session.navigateHome}
      onSelectBot={session.navigateExecutor}
      onSelectBrowser={session.navigateBrowser}
      onSelectCalls={session.navigateCalls}
      onSelectSettings={session.navigateSettings}
      onCreateBot={() => void session.createBot()}
      createBusy={session.createBusy}
    />
  );

  const banners = (
    <>
      {session.backendOK === false ? (
        <div className="banner no-drag">
          Voicee Go unreachable at {session.backendURL}. Start intact backend (
          <code>cd app/voicee && make dev</code>) or set <code>VOICEE_SPAWN_BACKEND=1</code>.
        </div>
      ) : null}
    </>
  );

  let workspaceBody: React.ReactNode = null;
  switch (session.workspace.type) {
    case "home":
      workspaceBody = (
        <HomeWorkspace
          greeting={timeOfDayGreeting()}
          focusLine="Here is your focus for today."
          priorities={priorities.items}
          prioritiesConfigured={priorities.configured}
          quickActions={quickActions}
          onQuickAction={onQuickAction}
          busy={session.busy && !viewingNavigator}
          commandSlot={commandInput}
          chatSlot={hubChatStrip}
          error={session.error || session.speech.error}
        />
      );
      break;
    case "calls":
      workspaceBody = (
        <CallsWorkspace
          call={session.call}
          terminalCall={session.terminalCall}
          lines={session.lines}
          profile={session.profile}
          durationLabel={session.durationLabel}
          muted={!!session.call?.muted}
          ptt={session.ptt}
          busy={session.busy}
          txState={session.txState}
          agentReply={session.agentReply}
          agentState={session.agentState}
          tab={session.tab}
          onTab={session.setTab}
          insights={session.insights}
          quotes={session.quotes}
          compare={session.compare}
          crmGather={session.crmGather}
          brokerQuoteNumber={session.brokerQuoteNumber}
          composer={commandInput}
          error={session.error || session.speech.error}
          onDial={(phone) => void session.runCommand(`call ${phone}`)}
          onMute={() => void session.toggleMute()}
          onHangup={() => void session.hangup()}
          onPTTStart={() => void session.togglePTT(true)}
          onPTTEnd={() => void session.togglePTT(false)}
          onDismissEnded={session.dismissEndedCall}
        />
      );
      break;
    case "browser":
      workspaceBody = (
        <BrowserWorkspace
          urlHint={
            session.browserProgress?.url ||
            session.browserTabs[0]?.url ||
            "Browser session"
          }
          status={session.browserAgentStatus}
          hostActive={session.browserHostActive}
          log={session.navigatorAgent?.log || []}
          chatEndRef={session.chatEndRef}
          composer={commandInput}
          error={session.error}
          liveReply={session.agentReply}
        />
      );
      break;
    case "agent": {
      const botId = session.workspace.botId;
      const resolved =
        session.bots.find((b) => b.id === botId) ||
        session.mainBot || {
          id: botId,
          name: "Brokee",
          role: "OpenBot agent",
          threadId: null,
          avatarShape: "blob" as const,
          avatarColor: "blue" as const,
        };
      workspaceBody = (
        <AgentWorkspace
          bot={resolved}
          status={session.botStatuses[botId] || "idle"}
          agentReply={session.agentReply}
          chat={session.chat}
          chatEndRef={session.chatEndRef}
          composer={commandInput}
          error={session.error}
          busy={session.busy && session.commandTargetBotId === botId}
          canInterrupt={!!session.activeTurnId}
          onInterrupt={() => void session.interruptAgent()}
          occupiedColors={occupiedAgentColors(session.bots, botId)}
          onUpdateIdentity={(input) => session.updateBot(input)}
        />
      );
      break;
    }
    case "agents":
      workspaceBody = (
        <AgentsWorkspace
          bots={session.bots}
          mainBotId={session.mainBotId}
          busy={session.createBusy}
          error={session.error}
          onCreate={(input) => session.createSpecialistBot(input)}
          onUpdate={(input) => session.updateBot(input)}
          onDelete={(botId) => session.deleteBot(botId)}
          onOpenChat={(botId) => session.navigateBot(botId)}
        />
      );
      break;
    case "settings":
      workspaceBody = (
        <SettingsWorkspace
          themePreference={themePreference}
          onCycleTheme={cycleTheme}
          speakReplies={session.speakReplies}
          onToggleSpeak={() => session.setSpeakReplies((v) => !v)}
          backendURL={session.backendURL}
          backendOK={session.backendOK}
          wsOK={session.wsOK}
          audioAdapter={session.audioAdapter}
          fullAccessWarning={session.fullAccessWarning}
          onManageAgents={session.navigateAgents}
        />
      );
      break;
    case "post_call":
      workspaceBody = session.terminalCall ? (
        <PostCallWorkspace
          terminalCall={session.terminalCall}
          profile={session.profile}
          lines={session.lines}
          insights={session.insights}
          quotes={session.quotes}
          compare={session.compare}
          composer={commandInput}
          onDismiss={session.dismissPostCall}
        />
      ) : (
        <div className="sub no-drag">No post-call summary.</div>
      );
      break;
    default: {
      const _exhaustive: never = session.workspace;
      workspaceBody = _exhaustive;
    }
  }

  return (
    <ApplicationShell
      workspace={session.workspace}
      header={header}
      toolbar={toolbar}
      banner={banners}
    >
      {workspaceBody}
      {session.speech.error && session.workspace.type !== "home" ? (
        <div className="err no-drag">Mic: {session.speech.error}</div>
      ) : null}
      {!session.speech.supported && session.workspace.type === "home" ? (
        <div className="sub no-drag">Speech recognition unavailable — use text or chips.</div>
      ) : null}
    </ApplicationShell>
  );
}
