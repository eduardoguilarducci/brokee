import { Phone, Plus, Settings } from "lucide-react";
import type { AgentExecStatus, OpenBotBotSummary } from "../../state/openBotBots";
import { isLessonsId } from "../../state/executionAgents";
import { isBrowserNavigator } from "../../state/sidebarAgents";
import { presentToolbarBot } from "../../state/toolbarPresentation";
import { moodFromAgent, type AvatarMood } from "../CompanionAvatar";
import { AgentToolbarItem } from "../agents/AgentToolbarItem";
import { IconButton } from "../ui";

type Props = {
  mainBot: OpenBotBotSummary | null;
  subBots: OpenBotBotSummary[];
  selectedBotId: string | null;
  homeSelected: boolean;
  settingsSelected: boolean;
  browserSelected: boolean;
  lessonsSelected: boolean;
  callsSelected: boolean;
  callActive?: boolean;
  botStatuses: Record<string, AgentExecStatus>;
  mainMood: AvatarMood;
  onSelectHome: () => void;
  onSelectBot: (botId: string) => void;
  onSelectBrowser: () => void;
  onSelectLessons: () => void;
  onSelectCalls: () => void;
  onSelectSettings: () => void;
  onCreateBot?: () => void;
  createBusy?: boolean;
};

export function AgentToolbar({
  mainBot,
  subBots,
  selectedBotId,
  homeSelected,
  settingsSelected,
  browserSelected,
  lessonsSelected,
  callsSelected,
  callActive = false,
  botStatuses,
  mainMood,
  onSelectHome,
  onSelectBot,
  onSelectBrowser,
  onSelectLessons,
  onSelectCalls,
  onSelectSettings,
  onCreateBot,
  createBusy = false,
}: Props) {
  const homePresentation = presentToolbarBot(
    mainBot || {
      id: "main",
      name: "Amor",
      role: "Amor hub",
      threadId: null,
      avatarShape: "heart",
      avatarColor: "blue",
    },
    { home: true },
  );

  return (
    <aside className="agent-toolbar no-drag" aria-label="Amor agents">
      <div className="agent-toolbar-top">
        <AgentToolbarItem
          id={mainBot?.id || "main"}
          label="Amor — Home"
          caption={homePresentation.caption}
          color={homePresentation.color}
          variant={homePresentation.variant}
          shape={homePresentation.shape}
          size="toolbar-main"
          mood={mainMood}
          status={mainBot ? botStatuses[mainBot.id] || "idle" : "idle"}
          selected={homeSelected}
          onSelect={onSelectHome}
        />
      </div>

      <div className="agent-toolbar-divider" aria-hidden />

      <div className="agent-toolbar-middle" role="list" aria-label="Specialists">
        {subBots.map((bot) => {
          const status = botStatuses[bot.id] || "idle";
          const mood = moodFromAgent({
            listening: false,
            busy: status === "running",
            agentState: status === "failed" ? "error" : status === "running" ? "thinking" : "idle",
          });
          const selected = isBrowserNavigator(bot.id)
            ? browserSelected
            : isLessonsId(bot.id)
              ? lessonsSelected
              : selectedBotId === bot.id &&
                !homeSelected &&
                !settingsSelected &&
                !browserSelected &&
                !lessonsSelected &&
                !callsSelected;
          const presentation = presentToolbarBot(bot);
          const label = isBrowserNavigator(bot.id)
            ? "Navigator — Browser"
            : isLessonsId(bot.id)
              ? "Lessons — Teach a task"
              : `${bot.name}${bot.role ? ` · ${bot.role}` : ""}`;
          return (
            <div key={bot.id} role="listitem">
              <AgentToolbarItem
                id={bot.id}
                label={label}
                caption={presentation.caption}
                color={presentation.color}
                variant={presentation.variant}
                glyph={presentation.glyph}
                shape={presentation.shape}
                size="toolbar-sub"
                mood={mood}
                status={status}
                selected={selected}
                onSelect={() => {
                  if (isBrowserNavigator(bot.id)) onSelectBrowser();
                  else if (isLessonsId(bot.id)) onSelectLessons();
                  else onSelectBot(bot.id);
                }}
              />
            </div>
          );
        })}
      </div>

      <div className="agent-toolbar-divider" aria-hidden />

      <div className="agent-toolbar-bottom" aria-label="Workspace actions">
        <IconButton
          label={callActive ? "Calls — active call" : "Calls"}
          active={callsSelected || callActive}
          onClick={onSelectCalls}
        >
          <Phone aria-hidden size={16} />
        </IconButton>
        {onCreateBot ? (
          <IconButton label="Add OpenBot agent" onClick={onCreateBot} disabled={createBusy}>
            <Plus aria-hidden size={16} />
          </IconButton>
        ) : null}
        <IconButton
          label="Settings"
          active={settingsSelected}
          onClick={onSelectSettings}
        >
          <Settings aria-hidden size={16} />
        </IconButton>
      </div>
    </aside>
  );
}
