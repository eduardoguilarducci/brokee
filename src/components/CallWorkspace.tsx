import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { CallView, CustomerProfile, InsightsSnapshot, Quote, QuoteCompare } from "../api/client";
import type { TabId } from "../machines/presentation";
import { CallHeader } from "./CallHeader";
import { CustomerProfileCard } from "./CustomerProfileCard";
import { LiveTranscript, type TranscriptLine } from "./LiveTranscript";
import { Badge, EmptyState } from "./ui";

type Props = {
  call: CallView;
  lines: TranscriptLine[];
  profile: CustomerProfile | null;
  durationLabel: string;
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
  browserOverlay?: ReactNode;
  composer: ReactNode;
  error?: string | null;
  onMute: () => void;
  onHangup: () => void;
  onPTTStart: () => void;
  onPTTEnd: () => void;
  onOpenCRM: () => void;
};

function useSideLayout() {
  const [side, setSide] = useState(
    typeof window !== "undefined" ? window.innerWidth >= 520 : false,
  );
  useEffect(() => {
    const onResize = () => setSide(window.innerWidth >= 520);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return side;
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
  agentState: _agentState,
  tab,
  onTab,
  insights,
  quotes,
  compare,
  browserOverlay,
  composer,
  error,
  onMute,
  onHangup,
  onPTTStart,
  onPTTEnd,
  onOpenCRM,
}: Props) {
  const sideLayout = useSideLayout();
  const [profileExpanded, setProfileExpanded] = useState(sideLayout);

  useEffect(() => {
    if (sideLayout) setProfileExpanded(true);
  }, [sideLayout]);

  const remoteNumber = useMemo(() => {
    if ((call.direction || "OUTBOUND") === "INBOUND") {
      return call.callerId || call.destination || "";
    }
    return call.destination || call.callerId || "";
  }, [call]);

  const customerLabel = profile?.fullName || "CUSTOMER";

  const profileCard = (
    <CustomerProfileCard
      profile={profile}
      expanded={profileExpanded}
      onToggle={() => setProfileExpanded((v) => !v)}
      sideLayout={sideLayout}
      onOpenCRM={profile?.recordUrl ? onOpenCRM : undefined}
    />
  );

  return (
    <div className={`call-workspace ${sideLayout ? "layout-side" : "layout-stack"}`}>
      <CallHeader
        remoteNumber={remoteNumber}
        customerName={profile?.fullName}
        direction={call.direction || "OUTBOUND"}
        state={call.state}
        durationLabel={durationLabel}
        muted={muted}
        ptt={ptt}
        txState={txState}
        agentReply={agentReply}
        busy={busy}
        onMute={onMute}
        onHangup={onHangup}
        onPTTStart={onPTTStart}
        onPTTEnd={onPTTEnd}
      />

      {browserOverlay}

      {!sideLayout ? profileCard : null}

      <div className="workspace-main">
        <div className="workspace-conversation">
          <div className="tabs no-drag">
            {(["conversation", "insights", "quotes"] as TabId[]).map((id) => (
              <button
                key={id}
                type="button"
                className={tab === id ? "tab active" : "tab"}
                onClick={() => onTab(id)}
              >
                {id[0].toUpperCase() + id.slice(1)}
              </button>
            ))}
          </div>

          <div className="workspace-panel no-drag">
            {tab === "conversation" ? (
              <LiveTranscript lines={lines} customerLabel={customerLabel} />
            ) : null}

            {tab === "insights" ? (
              insights ? (
                <div className="panel-pad">
                  <Badge tone="info">SIMULATED</Badge>
                  <p>{insights.summary}</p>
                  <div className="kv">
                    <dt>Topics</dt>
                    <dd>{insights.topics.join(", ")}</dd>
                    <dt>Sentiment</dt>
                    <dd>{insights.sentiment}</dd>
                    <dt>Actions</dt>
                    <dd>{insights.actionItems.join(" · ")}</dd>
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
                <Badge tone="info">SIMULATED FIXTURES</Badge>
                {compare ? <p className="sub">{compare.rationale}</p> : null}
                {(compare?.quotes || quotes).length === 0 ? (
                  <EmptyState
                    title="No quotes"
                    description="Ask “quotes for Alice” during the call."
                  />
                ) : (
                  (compare?.quotes || quotes).map((q) => (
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
                  ))
                )}
              </div>
            ) : null}
          </div>
        </div>

        {sideLayout ? <aside className="workspace-aside">{profileCard}</aside> : null}
      </div>

      <div className="composer-slot workspace-composer">{composer}</div>
      <p className="messaging-note meta no-drag">
        AI commands use the composer · Customer messaging is not configured
      </p>
      {error ? <div className="err no-drag">{error}</div> : null}
    </div>
  );
}
