import {
  CheckCircle2,
  MessageSquareText,
  Sparkles,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { CallView, CustomerProfile, InsightsSnapshot, Quote, QuoteCompare } from "../api/client";
import type { TabId } from "../machines/presentation";
import type { CrmGatherSnapshot } from "../state/crmScrapeSimulation";
import { CallContactCard } from "./CallContactCard";
import { CallControlsBar } from "./CallControlsBar";
import { CallHeader } from "./CallHeader";
import { CrmGatherPanel } from "./CrmGatherPanel";
import { BrowserHostSlot } from "./BrowserHostSlot";
import { CrmLookupPanel } from "./CrmLookupPanel";
import { NewClientPanel } from "./NewClientPanel";
import { useDomain } from "../domain/domainStore";
import { getCompanionActions } from "../domain/companionActions";
import { ListeningBar } from "./ListeningBar";
import { LiveInsightsStrip } from "./LiveInsightsStrip";
import { LiveTranscript, type TranscriptLine } from "./LiveTranscript";
import { Badge, EmptyState } from "./ui";

type Props = {
  call: CallView;
  lines: TranscriptLine[];
  profile: CustomerProfile | null;
  durationLabel: ReactNode;
  muted: boolean;
  ptt: boolean;
  busy: boolean;
  txState: string;
  agentReply: string;
  agentState: string;
  tab: TabId;
  onTab: (t: TabId) => void;
  insights: InsightsSnapshot | null;
  quotes: Quote[];
  compare: QuoteCompare | null;
  crmGather?: CrmGatherSnapshot | null;
  brokerQuoteNumber?: string | null;
  browserOverlay?: ReactNode;
  composer: ReactNode;
  error?: string | null;
  onMute: () => void;
  onHangup: () => void;
  onPTTStart: () => void;
  onPTTEnd: () => void;
};

const TABS: { id: TabId; label: string; icon: typeof Sparkles }[] = [
  { id: "conversation", label: "Live Transcription", icon: MessageSquareText },
  { id: "insights", label: "Insights", icon: Sparkles },
  { id: "quotes", label: "Next Steps", icon: CheckCircle2 },
];

function contextFromProfile(profile: CustomerProfile | null): string | null {
  if (!profile) return null;
  if (profile.pendingActions?.some((a) => /renew/i.test(a))) return "On a call · Renewal";
  if (profile.nextRenewalAt) return "On a call · Renewal";
  if (profile.currentPolicies?.[0]?.type) {
    return `On a call · ${profile.currentPolicies[0].type}`;
  }
  return "On a call";
}

export function CallWorkspace({
  call,
  lines,
  profile,
  durationLabel,
  muted,
  ptt,
  busy,
  txState,
  agentReply,
  agentState,
  tab,
  onTab,
  insights,
  quotes,
  compare,
  crmGather = null,
  brokerQuoteNumber = null,
  browserOverlay,
  composer,
  error,
  onMute,
  onHangup,
  onPTTStart,
  onPTTEnd,
}: Props) {
  const [notesOpen, setNotesOpen] = useState(false);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [dialBuffer, setDialBuffer] = useState("");

  const remoteNumber = useMemo(() => {
    if ((call.direction || "OUTBOUND") === "INBOUND") {
      return call.callerId || call.destination || "";
    }
    return call.destination || call.callerId || "";
  }, [call]);

  const crmLookup = useDomain((s) => s.crmLookup);
  const lookupForThisCall = crmLookup && crmLookup.callId === call.id ? crmLookup : null;
  const crmLive = useDomain((s) => s.crmLive);
  const newClient = useDomain((s) => s.newClient);
  const newClientForThisCall = newClient && newClient.callId === call.id ? newClient : null;
  // The checklist stands in for the customer card until the broker saves.
  const showNewClient =
    newClientForThisCall && (newClientForThisCall.status === "collecting" || newClientForThisCall.status === "saving");
  const customerLabel = profile?.fullName || "Customer";
  const ended = ["TERMINATED", "FAILED", "TERMINATING"].includes(call.state);
  const showCrmLive = Boolean(lookupForThisCall && crmLive);
  const connected = call.state === "ESTABLISHED";
  const gathering = Boolean(crmGather?.active);
  const listeningActive =
    txState === "streaming" ||
    agentState === "listening" ||
    (!busy && connected && tab === "conversation");

  return (
    <div className="call-workspace call-workspace-live">
      <CallHeader
        remoteNumber={remoteNumber}
        customerName={profile?.fullName}
        direction={call.direction || "OUTBOUND"}
        state={call.state}
        contextLabel={
          (gathering || lookupForThisCall?.status === "running") && !profile?.fullName
            ? "On a call · Finding in your CRM…"
            : contextFromProfile(profile)
        }
        muted={muted}
        ptt={ptt}
        txState={txState}
        agentReply={agentReply}
      />

      {browserOverlay}

      {/* Right under the header, so its position never moves while the panels below change. */}
      {showCrmLive ? (
        <div className="crm-live">
          <BrowserHostSlot active={!ended} label="Your CRM, live" />
        </div>
      ) : null}

      {lookupForThisCall ? (
        <CrmLookupPanel
          lookup={lookupForThisCall}
          newClient={newClientForThisCall}
          onOpenCrm={() => getCompanionActions().openCrmRecord()}
          onPickCandidate={(name) => getCompanionActions().pickCrmCandidate(name)}
          live={showCrmLive}
          onToggleLive={(on) => getCompanionActions().setCrmLive(on)}
        />
      ) : crmGather?.active ? (
        <CrmGatherPanel gather={crmGather} />
      ) : null}

      {showNewClient ? (
        <NewClientPanel
          draft={newClientForThisCall}
          ended={ended}
          onEdit={(key, value) => getCompanionActions().editNewClientField(key, value)}
          onSave={() => getCompanionActions().saveNewClient()}
        />
      ) : (
      <CallContactCard
        profile={profile}
        remoteNumber={remoteNumber}
        quotes={quotes}
        gathering={gathering}
        brokerQuoteNumber={
          brokerQuoteNumber || crmGather?.brokerQuoteNumber || profile?.brokerQuoteNumber
        }
      />
      )}

      <div className="workspace-main">
        <div className="workspace-conversation">
          <div className="tabs call-tabs no-drag" role="tablist" aria-label="Call panels">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={tab === id ? "tab active" : "tab"}
                onClick={() => onTab(id)}
              >
                <Icon aria-hidden size={14} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="workspace-panel no-drag" role="tabpanel">
            {tab === "conversation" ? (
              <>
                <LiveTranscript lines={lines} customerLabel={customerLabel} />
                <ListeningBar
                  active={listeningActive}
                  label={
                    agentState === "speaking"
                      ? "Speaking…"
                      : busy
                        ? "Working…"
                        : "Listening…"
                  }
                />
              </>
            ) : null}

            {tab === "insights" ? (
              insights ? (
                <div className="panel-pad">
                  {insights.simulated ? <Badge tone="info">SIMULATED</Badge> : null}
                  <p>{insights.summary}</p>
                  <div className="kv">
                    <dt>Topics</dt>
                    <dd>{insights.topics.join(", ") || "—"}</dd>
                    <dt>Sentiment</dt>
                    <dd>{insights.sentiment}</dd>
                    <dt>Actions</dt>
                    <dd>{insights.actionItems.join(" · ") || "—"}</dd>
                  </div>
                </div>
              ) : (
                <div className="panel-pad">
                  <EmptyState
                    title="No insights yet"
                    description="Insights appear after finalized transcripts."
                  />
                </div>
              )
            ) : null}

            {tab === "quotes" ? (
              <div className="panel-pad">
                {(compare?.quotes || quotes).length === 0 &&
                !(profile?.pendingActions && profile.pendingActions.length > 0) ? (
                  <EmptyState
                    title="No next steps"
                    description="Action items and quotes will show up here during the call."
                  />
                ) : (
                  <>
                    {profile?.pendingActions && profile.pendingActions.length > 0 ? (
                      <div className="call-next-steps">
                        <h3 className="call-section-title">Pending actions</h3>
                        <ul className="call-next-list">
                          {profile.pendingActions.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {insights?.actionItems && insights.actionItems.length > 0 ? (
                      <div className="call-next-steps">
                        <h3 className="call-section-title">From this call</h3>
                        <ul className="call-next-list">
                          {insights.actionItems.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {(compare?.quotes || quotes).length > 0 ? (
                      <>
                        <h3 className="call-section-title">Quotes</h3>
                        {compare ? <p className="sub">{compare.rationale}</p> : null}
                        {(compare?.quotes || quotes).map((q) => (
                          <div
                            key={q.id}
                            className={compare?.bestId === q.id ? "quote best" : "quote"}
                          >
                            <strong>{q.carrier}</strong>
                            <div className="sub">{q.product}</div>
                            <div className="kv">
                              <dt>Premium</dt>
                              <dd>${q.premiumMonthly.toFixed(2)}/mo</dd>
                              <dt>Deductible</dt>
                              <dd>${q.deductible.toFixed(0)}</dd>
                              <dt>Coverage</dt>
                              <dd>{q.coverage}</dd>
                            </div>
                          </div>
                        ))}
                      </>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
          </div>

          {tab === "conversation" ? <LiveInsightsStrip insights={insights} /> : null}
        </div>
      </div>

      {keypadOpen ? (
        <div className="call-keypad no-drag" aria-label="Keypad">
          <div className="call-keypad-display" aria-live="polite">
            {dialBuffer || "Enter digits"}
          </div>
          <div className="call-keypad-grid">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map((digit) => (
              <button
                key={digit}
                type="button"
                className="call-keypad-key"
                onClick={() => setDialBuffer((prev) => `${prev}${digit}`.slice(0, 32))}
              >
                {digit}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn"
            disabled={!dialBuffer}
            onClick={() => setDialBuffer("")}
          >
            Clear
          </button>
        </div>
      ) : null}

      {notesOpen ? (
        <div className="call-notes-panel no-drag" aria-label="Call notes">
          {profile?.notes ? (
            <p className="call-notes-existing">{profile.notes}</p>
          ) : (
            <p className="sub">No CRM notes on file. Use the composer for AI commands.</p>
          )}
          <div className="composer-slot workspace-composer">{composer}</div>
        </div>
      ) : (
        <div className="composer-slot workspace-composer call-composer-compact">{composer}</div>
      )}

      <CallControlsBar
        durationLabel={durationLabel}
        muted={muted}
        ptt={ptt}
        busy={busy}
        notesOpen={notesOpen}
        keypadOpen={keypadOpen}
        connected={connected}
        ended={ended}
        onMute={onMute}
        onHangup={onHangup}
        onPTTStart={onPTTStart}
        onPTTEnd={onPTTEnd}
        onToggleNotes={() => {
          setKeypadOpen(false);
          setNotesOpen((v) => !v);
        }}
        onToggleKeypad={() => {
          setNotesOpen(false);
          setKeypadOpen((v) => !v);
        }}
      />

      {error ? <div className="err no-drag">{error}</div> : null}
    </div>
  );
}
