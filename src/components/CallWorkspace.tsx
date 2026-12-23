import { useMemo, type ReactNode } from "react";
import type { CallView, CustomerProfile, InsightsSnapshot, Quote, QuoteCompare } from "../api/client";
import type { TabId } from "../machines/presentation";
import type { CrmGatherSnapshot } from "../state/crmScrapeSimulation";
import { CallContactCard } from "./CallContactCard";
import { CallControlsBar } from "./CallControlsBar";
import { CallHeader } from "./CallHeader";
import { CrmGatherPanel } from "./CrmGatherPanel";
import { CrmLookupPanel } from "./CrmLookupPanel";
import { NewClientPanel } from "./NewClientPanel";
import { CallSavePanel } from "./CallSavePanel";
import { useDomain } from "../domain/domainStore";
import { useChrome } from "../chrome/chromeStore";
import { getCompanionActions } from "../domain/companionActions";
import { ListeningBar } from "./ListeningBar";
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

// Same three tabs as the Goal 1 prototype. "quotes" holds the call's notes and next steps.
const TABS: { id: TabId; label: string }[] = [
  { id: "conversation", label: "Transcript" },
  { id: "insights", label: "Insights" },
  { id: "quotes", label: "Notes" },
];

/**
 * The call screen, laid out like the Goal 1 prototype
 * (docs/product/prototypes/g1-call-flow.html): call card, Navigator strip,
 * customer card (or the new-client checklist), Transcript / Insights / Notes,
 * the listening line, and Mute / Hold / End call.
 */
export function CallWorkspace({
  call,
  lines,
  profile,
  durationLabel,
  muted,
  ptt,
  busy,
  txState,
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
  const remoteNumber = useMemo(() => {
    if ((call.direction || "OUTBOUND") === "INBOUND") {
      return call.callerId || call.destination || "";
    }
    return call.destination || call.callerId || "";
  }, [call]);

  const crmLookup = useDomain((s) => s.crmLookup);
  const lookupForThisCall = crmLookup && crmLookup.callId === call.id ? crmLookup : null;
  const navigatorSide = useChrome((s) => s.navigatorSide);
  const newClient = useDomain((s) => s.newClient);
  const newClientForThisCall = newClient && newClient.callId === call.id ? newClient : null;
  // The checklist stands in for the customer card until the broker saves.
  const showNewClient =
    newClientForThisCall && (newClientForThisCall.status === "collecting" || newClientForThisCall.status === "saving");
  const callSave = useDomain((s) => s.callSave);
  const callSaveForThisCall = callSave && callSave.callId === call.id ? callSave : null;
  const customerMemory = useDomain((s) => s.customerMemory);
  const customerLabel = profile?.fullName || "Customer";
  const ended = ["TERMINATED", "FAILED", "TERMINATING"].includes(call.state);
  const connected = call.state === "ESTABLISHED";
  const gathering = Boolean(crmGather?.active);
  const listeningActive = connected && (txState === "streaming" || agentState === "listening" || !busy);
  const listenLabel = ended
    ? "Call ended"
    : !connected
      ? "Waiting for the call to connect…"
      : agentState === "speaking"
        ? "Amor is speaking…"
        : "Listening · both sides";
  const actions = getCompanionActions();
  const nextSteps = [...(profile?.pendingActions ?? []), ...(insights?.actionItems ?? [])];
  const quoteList = compare?.quotes || quotes;

  return (
    <div className="call-workspace call-screen">
      <CallHeader
        remoteNumber={remoteNumber}
        customerName={profile?.fullName}
        state={call.state}
        durationLabel={durationLabel}
        muted={muted}
        onHold={ptt}
      />

      {browserOverlay}

      {lookupForThisCall ? (
        <CrmLookupPanel
          lookup={lookupForThisCall}
          newClient={newClientForThisCall}
          live={navigatorSide}
          onShowBrowser={() => actions.setNavigatorSide(true)}
        />
      ) : crmGather?.active ? (
        <CrmGatherPanel gather={crmGather} />
      ) : null}

      {callSaveForThisCall && ended ? (
        <CallSavePanel
          draft={callSaveForThisCall}
          onToggle={(key) => actions.toggleCallChange(key)}
          onEdit={(key, value) => actions.editCallChange(key, value)}
          onNote={(note) => actions.setCallNote(note)}
          onTask={(task, on) => actions.setCallTask(task, on)}
          onSave={() => actions.saveCall()}
          onKeep={() => actions.keepCallInAmor()}
          onReveal={() => actions.revealCallData(call.id)}
        />
      ) : showNewClient ? (
        <NewClientPanel
          draft={newClientForThisCall}
          ended={ended}
          onEdit={(key, value) => actions.editNewClientField(key, value)}
          onSave={() => actions.saveNewClient()}
        />
      ) : (
        <CallContactCard
          profile={profile}
          remoteNumber={remoteNumber}
          lookup={lookupForThisCall}
          gathering={gathering}
          brokerQuoteNumber={brokerQuoteNumber || crmGather?.brokerQuoteNumber || profile?.brokerQuoteNumber}
          onOpenRecord={() => actions.openCrmRecord()}
          onPickCandidate={(name) => actions.pickCrmCandidate(name)}
        />
      )}

      <div className="call-tabs no-drag" role="tablist" aria-label="Call panels">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "call-tab is-on" : "call-tab"}
            onClick={() => onTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="call-panel no-drag" role="tabpanel">
        {tab === "conversation" ? (
          <LiveTranscript
            lines={lines}
            customerLabel={customerLabel}
            agentLabel="You"
            emptyMessage={connected ? "Waiting for the first words…" : "The transcript starts when the call connects."}
          />
        ) : null}

        {tab === "insights" ? (
          <div className="panel-pad">
            {insights ? (
              <>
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
              </>
            ) : (
              <EmptyState title="No insights yet" description="Insights appear after finalized transcripts." />
            )}
          </div>
        ) : null}

        {tab === "quotes" ? (
          <div className="panel-pad call-notes">
            {profile?.notes ? (
              <>
                <h3 className="call-section-title">From your CRM</h3>
                <p className="call-notes-existing">{profile.notes}</p>
              </>
            ) : null}
            {customerMemory ? (
              <>
                <h3 className="call-section-title">From Amor's memory</h3>
                {customerMemory.lastCall ? (
                  <p className="call-notes-existing">
                    Last call {new Date(customerMemory.lastCall.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    {customerMemory.lastCall.summary ? `: ${customerMemory.lastCall.summary}` : ""}
                  </p>
                ) : null}
                {customerMemory.openFollowUps.length ? (
                  <ul className="call-next-list">
                    {customerMemory.openFollowUps.map((f) => (
                      <li key={`${f.title}|${f.due ?? ""}`}>
                        {f.title}
                        {f.due ? ` (due ${f.due})` : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : null}
            {nextSteps.length > 0 ? (
              <>
                <h3 className="call-section-title">Next steps</h3>
                <ul className="call-next-list">
                  {nextSteps.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            ) : null}
            {quoteList.length > 0 ? (
              <>
                <h3 className="call-section-title">Quotes</h3>
                {compare ? <p className="sub">{compare.rationale}</p> : null}
                {quoteList.map((q) => (
                  <div key={q.id} className={compare?.bestId === q.id ? "quote best" : "quote"}>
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
            {!profile?.notes && !customerMemory && nextSteps.length === 0 && quoteList.length === 0 ? (
              <p className="sub">No notes yet. Ask Amor below to note something or look something up during the call.</p>
            ) : null}
            <div className="composer-slot workspace-composer">{composer}</div>
          </div>
        ) : null}
      </div>

      <ListeningBar active={listeningActive} label={listenLabel} />

      <CallControlsBar
        muted={muted}
        ptt={ptt}
        busy={busy}
        ended={ended}
        onMute={onMute}
        onHangup={onHangup}
        onPTTStart={onPTTStart}
        onPTTEnd={onPTTEnd}
      />

      {error ? <div className="err no-drag">{error}</div> : null}
    </div>
  );
}
