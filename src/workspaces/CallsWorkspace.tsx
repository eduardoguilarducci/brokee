import { Phone, PhoneCall } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { CallView, CustomerProfile, InsightsSnapshot, Quote, QuoteCompare } from "../api/client";
import { normalizeE164 } from "../agent/voiceeShortcuts";
import { CallWorkspace } from "../components/CallWorkspace";
import type { TranscriptLine } from "../components/LiveTranscript";
import { Button } from "../components/ui";
import type { TabId } from "../machines/presentation";
import type { CrmGatherSnapshot } from "../state/crmScrapeSimulation";
import { DEMO_RECENT_CONTACTS, type RecentContact } from "../state/recentContacts";

type Props = {
  call: CallView | null;
  /** Ended call kept on-screen so CRM data remains visible after hangup. */
  terminalCall?: CallView | null;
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
  composer: ReactNode;
  error?: string | null;
  contacts?: RecentContact[];
  onDial: (phone: string) => void;
  onMute: () => void;
  onHangup: () => void;
  onPTTStart: () => void;
  onPTTEnd: () => void;
  onDismissEnded?: () => void;
};

export function CallsWorkspace({
  call,
  terminalCall = null,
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
  composer,
  error,
  contacts = DEMO_RECENT_CONTACTS,
  onDial,
  onMute,
  onHangup,
  onPTTStart,
  onPTTEnd,
  onDismissEnded,
}: Props) {
  const activeOrEnded = call ?? terminalCall;
  if (activeOrEnded) {
    return (
      <CallWorkspace
        call={activeOrEnded}
        lines={lines}
        profile={profile}
        durationLabel={durationLabel}
        muted={muted}
        ptt={ptt}
        busy={busy}
        txState={txState}
        agentReply={agentReply}
        agentState={agentState}
        tab={tab}
        onTab={onTab}
        insights={insights}
        quotes={quotes}
        compare={compare}
        crmGather={crmGather}
        brokerQuoteNumber={brokerQuoteNumber}
        composer={composer}
        error={error}
        onMute={onMute}
        onHangup={call ? onHangup : onDismissEnded || onHangup}
        onPTTStart={onPTTStart}
        onPTTEnd={onPTTEnd}
        browserOverlay={null}
      />
    );
  }

  return (
    <CallsDialer
      contacts={contacts}
      busy={busy}
      error={error}
      onDial={onDial}
    />
  );
}

function CallsDialer({
  contacts,
  busy,
  error,
  onDial,
}: {
  contacts: RecentContact[];
  busy: boolean;
  error?: string | null;
  onDial: (phone: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dial, setDial] = useState("");
  const normalized = normalizeE164(dial);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!normalized || busy) return;
    onDial(normalized);
    setDial("");
  }

  return (
    <div className="calls-workspace no-drag">
      <header className="calls-workspace-header">
        <div className="calls-workspace-title-row">
          <span className="calls-workspace-icon" aria-hidden>
            <Phone size={18} />
          </span>
          <div>
            <h1 className="calls-workspace-title">Calls</h1>
            <p className="sub">Dial via SIP · transcription lands here during the call.</p>
          </div>
        </div>
      </header>

      <section className="calls-dial-panel" aria-label="New number">
        <form className="calls-dial-form" onSubmit={submit}>
          <label className="calls-dial-label" htmlFor="calls-dial-input">
            Phone number
          </label>
          <div className="calls-dial-row">
            <input
              id="calls-dial-input"
              ref={inputRef}
              className="input calls-dial-input"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={dial}
              onChange={(e) => setDial(e.target.value)}
              placeholder="US number — e.g. (512) 555-0142"
              disabled={busy}
              aria-label="Phone number to dial"
            />
            <Button
              variant="primary"
              type="submit"
              disabled={busy || !normalized}
              title="Place SIP call"
            >
              <PhoneCall aria-hidden size={16} />
              Call
            </Button>
          </div>
        </form>
      </section>

      <section className="calls-recent" aria-label="Recent customers">
        <h2 className="home-section-title">Recent customers</h2>
        <ul className="calls-recent-list">
          {contacts.map((c) => (
            <li key={c.id} className="calls-recent-item">
              <div className="calls-recent-identity">
                <div className="calls-recent-name">{c.name}</div>
                <div className="sub calls-recent-meta">
                  {c.company} · <span className="calls-recent-phone">{c.phone}</span>
                </div>
              </div>
              <Button
                variant="primary"
                type="button"
                disabled={busy}
                title={`Call ${c.name}`}
                onClick={() => onDial(c.phone)}
              >
                <Phone aria-hidden size={14} />
                Dial
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {error ? <div className="err">{error}</div> : null}
    </div>
  );
}
