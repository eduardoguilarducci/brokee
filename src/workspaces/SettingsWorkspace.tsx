import { useCallback, useEffect, useState } from "react";
import type { ThemePreference } from "../theme/theme";
import { ThemeToggle } from "../components/ui";
import { crmConnectionLabel, type CrmSettingsView } from "../crm/crmSettings";
import { getCompanionActions } from "../domain/companionActions";
import {
  LLM_PRESETS,
  type LlmPreset,
  type LlmSettingsView,
} from "../lessons/modelSettings";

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

const PRESET_OPTIONS: Array<{ id: LlmPreset; label: string }> = [
  { id: "openai", label: LLM_PRESETS.openai.label },
  { id: "xai", label: LLM_PRESETS.xai.label },
  { id: "anthropic", label: LLM_PRESETS.anthropic.label },
  { id: "custom", label: "Custom" },
];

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
  const [llm, setLlm] = useState<LlmSettingsView | null>(null);
  const [modelDraft, setModelDraft] = useState("");
  const [baseDraft, setBaseDraft] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState<string | null>(null);

  const refreshLlm = useCallback(async () => {
    if (!window.companion?.getLlmSettings) return;
    const view = await window.companion.getLlmSettings();
    setLlm(view);
    setModelDraft(view.model);
    setBaseDraft(view.baseURL);
    setKeyDraft("");
  }, []);

  useEffect(() => {
    void refreshLlm();
  }, [refreshLlm]);

  // ——— CRM (Goal 1) ———
  const [crm, setCrm] = useState<CrmSettingsView | null>(null);
  const [crmDraft, setCrmDraft] = useState("");
  const [crmNote, setCrmNote] = useState<string | null>(null);
  const crmAvailable = typeof window.voiceeAgent?.crmGetSettings === "function";

  useEffect(() => {
    if (!crmAvailable) return;
    void window.voiceeAgent.crmGetSettings().then((view) => {
      setCrm(view);
      setCrmDraft(view.url);
    });
    return window.voiceeAgent.onCrmStatus((view) => setCrm(view));
  }, [crmAvailable]);

  async function saveCrmUrl() {
    if (!crm || crmDraft.trim() === crm.url) return;
    setCrmNote(null);
    try {
      const view = await window.voiceeAgent.crmSetUrl(crmDraft.trim());
      setCrm(view);
      setCrmDraft(view.url);
      setCrmNote("Saved. Amor is loading your CRM in the background.");
    } catch (err) {
      setCrmNote(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(err));
    }
  }

  async function forgetCrmRecipe() {
    const view = await window.voiceeAgent.crmForgetRecipe();
    setCrm(view);
    setCrmNote("Amor will work out your CRM's search again on the next call.");
  }

  async function saveLlm(patch: {
    preset?: LlmPreset;
    model?: string;
    baseURL?: string;
    apiKey?: string | null;
  }) {
    if (!window.companion?.setLlmSettings) return;
    setSaving(true);
    setSaveNote(null);
    try {
      const view = await window.companion.setLlmSettings(patch);
      setLlm(view);
      setModelDraft(view.model);
      setBaseDraft(view.baseURL);
      setKeyDraft("");
      setSaveNote(view.configured ? "Model ready for lesson Run." : "Add an API key to enable Run.");
    } catch (err) {
      setSaveNote(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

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

      {crmAvailable ? (
        <section className="settings-section" aria-label="CRM">
          <h2 className="home-section-title">CRM</h2>
          <p className="sub settings-note">
            When you press Call (or a call rings in), Amor finds the customer in your CRM by phone number or by the
            name heard on the call, and opens their record. Any web CRM works. Amor only reads
            it, and changes nothing there unless you press Save on a new client.
          </p>
          {!crm ? (
            <p className="sub">Loading CRM settings…</p>
          ) : (
            <>
              <label className="settings-field">
                <span>Web address</span>
                <input
                  className="input settings-input"
                  value={crmDraft}
                  onChange={(e) => setCrmDraft(e.target.value)}
                  onBlur={() => void saveCrmUrl()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void saveCrmUrl();
                  }}
                  placeholder="https://your-crm.example.com"
                  autoComplete="off"
                  spellCheck={false}
                  inputMode="url"
                />
              </label>
              <div className="settings-row">
                <span className="sub">
                  {crmConnectionLabel(crm.connection)}
                  {crm.recorded ? " · lookup recorded" : ""}
                  {crm.url === crm.defaultUrl ? " · demo CRM" : ""}
                </span>
                <span className="settings-preset-row">
                  <button type="button" className="btn primary" onClick={() => getCompanionActions().openCrmRecord()}>
                    {crm.connection === "signed_out" ? "Sign in" : "Open CRM"}
                  </button>
                  {crm.recorded ? (
                    <button type="button" className="btn" onClick={() => void forgetCrmRecipe()}>
                      Relearn search
                    </button>
                  ) : null}
                </span>
              </div>
              <p className="sub settings-note">
                You sign in inside Amor&apos;s browser. Amor never sees your password; the session
                stays in Amor&apos;s own CRM profile so you stay signed in between calls.
              </p>
              {crmNote ? <p className="sub settings-note">{crmNote}</p> : null}
            </>
          )}
        </section>
      ) : null}

      <section className="settings-section" aria-label="Lesson model">
        <h2 className="home-section-title">Model</h2>
        <p className="sub settings-note">
          Lesson Run calls this API from Amor. Desktop and browser tools stay on this Mac —
          only the decision tokens leave.
        </p>
        {!llm ? (
          <p className="sub">Loading model settings…</p>
        ) : (
          <>
            <div className="settings-row settings-row-stack">
              <span>Provider</span>
              <div className="settings-preset-row" role="group" aria-label="Model provider">
                {PRESET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`btn${llm.preset === opt.id ? " primary" : ""}`}
                    disabled={saving || llm.envOverrides.baseURL}
                    onClick={() => void saveLlm({ preset: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="settings-field">
              <span>Model id</span>
              <input
                className="input settings-input"
                value={modelDraft}
                disabled={saving || llm.envOverrides.model}
                onChange={(e) => setModelDraft(e.target.value)}
                onBlur={() => {
                  if (modelDraft.trim() !== llm.model) {
                    void saveLlm({ model: modelDraft.trim() });
                  }
                }}
                placeholder="gpt-4.1"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="settings-field">
              <span>Base URL</span>
              <input
                className="input settings-input"
                value={baseDraft}
                disabled={saving || llm.envOverrides.baseURL || llm.preset !== "custom"}
                onChange={(e) => setBaseDraft(e.target.value)}
                onBlur={() => {
                  if (llm.preset === "custom" && baseDraft.trim() !== llm.baseURL) {
                    void saveLlm({ baseURL: baseDraft.trim() });
                  }
                }}
                placeholder="https://api.openai.com/v1"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="settings-field">
              <span>API key{llm.apiKeySet ? ` (${llm.apiKeyHint})` : ""}</span>
              <input
                className="input settings-input"
                type="password"
                value={keyDraft}
                disabled={saving || llm.envOverrides.apiKey}
                onChange={(e) => setKeyDraft(e.target.value)}
                onBlur={() => {
                  if (keyDraft.trim()) void saveLlm({ apiKey: keyDraft.trim() });
                }}
                placeholder={llm.apiKeySet ? "•••• keep current key" : "sk-…"}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <div className="settings-row">
              <span className="sub">
                {llm.configured
                  ? `Ready · ${llm.effective.model}`
                  : "Not configured — Run stays disabled"}
                {llm.envOverrides.apiKey || llm.envOverrides.baseURL || llm.envOverrides.model
                  ? " · env override active"
                  : ""}
              </span>
              {llm.apiKeySet && !llm.envOverrides.apiKey ? (
                <button
                  type="button"
                  className="btn"
                  disabled={saving}
                  onClick={() => void saveLlm({ apiKey: "" })}
                >
                  Clear key
                </button>
              ) : null}
            </div>
            {saveNote ? <p className="sub settings-note">{saveNote}</p> : null}
          </>
        )}
      </section>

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
            Full-access chat agents can control the local Navigator browser and call Voicee
            telephony tools. Lesson Run uses the Model settings above and Amor’s own desktop
            tools — not a separate Computer Use app.
          </p>
        </section>
      ) : null}
    </div>
  );
}
