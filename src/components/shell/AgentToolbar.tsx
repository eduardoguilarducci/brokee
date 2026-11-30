import { Phone, Plus, Settings } from "lucide-react";
import type { AgentExecStatus, OpenBotBotSummary } from "../../state/openBotBots";
import { isBrowserNavigator } from "../../state/sidebarAgents";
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
  callsSelected: boolean;
  callActive?: boolean;
  botStatuses: Record<string, AgentExecStatus>;
  mainMood: AvatarMood;
  onSelectHome: () => void;
  onSelectBot: (botId: string) => void;
  onSelectBrowser: () => void;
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
  callsSelected,
  callActive = false,
  botStatuses,
  mainMood,
  onSelectHome,
  onSelectBot,
  onSelectBrowser,
  onSelectCalls,
  onSelectSettings,
  onCreateBot,
  createBusy = false,
}: Props) {
  return (
    <aside className="agent-toolbar no-drag" aria-label="Brokee agents">
      <div className="agent-toolbar-top">
        <AgentToolbarItem
          id={mainBot?.id || "main"}
          label="Brokee — Home"
          color="blue"
          size="toolbar-main"
          mood={mainMood}
          status={mainBot ? botStatuses[mainBot.id] || "idle" : "idle"}
          selected={homeSelected}
          onSelect={onSelectHome}
        />
      </div>

      <div className="agent-toolbar-middle" role="list">
        {subBots.map((bot) => {
          const status = botStatuses[bot.id] || "idle";
          const mood = moodFromAgent({
            listening: false,
            busy: status === "running",
            agentState: status === "failed" ? "error" : status === "running" ? "thinking" : "idle",
          });
          const selected = isBrowserNavigator(bot.id)
            ? browserSelected
            : selectedBotId === bot.id &&
              !homeSelected &&
              !settingsSelected &&
              !browserSelected &&
              !callsSelected;
          return (
            <div key={bot.id} role="listitem">
              <AgentToolbarItem
                id={bot.id}
                label={`${bot.name}${bot.role ? ` · ${bot.role}` : ""}`}
                color={bot.avatarColor}
                size="toolbar-sub"
                mood={mood}
                status={status}
                selected={selected}
                onSelect={() => {
                  if (isBrowserNavigator(bot.id)) onSelectBrowser();
                  else onSelectBot(bot.id);
                }}
              />
            </div>
          );
        })}
      </div>

      <div className="agent-toolbar-bottom">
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
