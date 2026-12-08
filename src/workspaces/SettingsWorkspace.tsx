import type { ThemePreference } from "../theme/theme";
import { ThemeToggle } from "../components/ui";

type Props = {
  themePreference: ThemePreference;
  onCycleTheme: () => void;
  speakReplies: boolean;
  onToggleSpeak: () => void;
  backendURL: string;
  backendOK: boolean | null;
  wsOK: boolean;
  audioAdapter: string;
  fullAccessWarning: boolean;
  onManageAgents?: () => void;
};

export function SettingsWorkspace({
  themePreference,
  onCycleTheme,
  speakReplies,
  onToggleSpeak,
  backendURL,
  backendOK,
  wsOK,
  audioAdapter,
  fullAccessWarning,
  onManageAgents,
}: Props) {
  return (
    <div className="settings-workspace no-drag">
      <h1 className="home-greeting-title">Settings</h1>
      <p className="sub">Application preferences and connection status.</p>

      {onManageAgents ? (
        <section className="settings-section">
          <h2 className="home-section-title">Agents</h2>
          <div className="settings-row">
            <span>Cloud-synced teammates</span>
            <button type="button" className="btn primary" onClick={onManageAgents}>
              Manage agents
            </button>
          </div>
        </section>
      ) : null}

      <section className="settings-section">
        <h2 className="home-section-title">Appearance</h2>
        <div className="settings-row">
          <span>Theme</span>
          <ThemeToggle preference={themePreference} onCycle={onCycleTheme} />
        </div>
        <div className="settings-row">
          <span>Speak replies</span>
          <button type="button" className="btn" onClick={onToggleSpeak}>
            {speakReplies ? "On" : "Off"}
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="home-section-title">Connection</h2>
        <div className="settings-row">
          <span>Backend</span>
          <code className="settings-mono">{backendURL}</code>
        </div>
        <div className="settings-row">
          <span>Health</span>
          <span className="sub">
            {backendOK === false ? "Unreachable" : backendOK ? "OK" : "Checking…"}
            {" · "}
            WS {wsOK ? "connected" : "disconnected"}
          </span>
        </div>
        <div className="settings-row">
          <span>Audio adapter</span>
          <span className="sub">{audioAdapter || "unknown"}</span>
        </div>
      </section>

      {fullAccessWarning ? (
        <section className="settings-section" role="note" aria-label="Full access">
          <h2 className="home-section-title">Full access</h2>
          <p className="sub settings-note">
            Full-access agents can control a local browser and call Voicee telephony tools.
            Codex/Claude CLIs must already be installed and authenticated.
          </p>
        </section>
      ) : null}
    </div>
  );
}
