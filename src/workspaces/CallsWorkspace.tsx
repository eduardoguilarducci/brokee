import { Phone } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { CallView, CustomerProfile, InsightsSnapshot, Quote, QuoteCompare } from "../api/client";
import { normalizeE164 } from "../agent/voiceeShortcuts";
import { CallWorkspace } from "../components/CallWorkspace";
import type { TranscriptLine } from "../components/LiveTranscript";
import { displayPhone } from "../components/CallHeader";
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

  const willDial = normalized ? displayPhone(normalized) : null;

  return (
    <div className="calls-workspace no-drag">
      <form className="dialer" onSubmit={submit} aria-label="New call">
        <div className="dialer-section">New call</div>
        <label className="dialer-label" htmlFor="calls-dial-input">
          Phone number
        </label>
        <input
          id="calls-dial-input"
          ref={inputRef}
          className="dialer-input"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={dial}
          onChange={(e) => setDial(e.target.value)}
          placeholder="(512) 555-0142"
          disabled={busy}
        />
        <div className="dialer-norm" aria-live="polite">
          {willDial ? (
            <>
              Will dial <b>{willDial}</b>
              {normalized?.startsWith("+1") ? " (US)" : null}.
            </>
          ) : (
            "Type a US number. Amor adds +1."
          )}
        </div>
        <button type="submit" className="dialer-call" disabled={busy || !normalized}>
          <Phone aria-hidden size={16} />
          Call
        </button>
        <p className="dialer-hint">Amor does everything after the Call button: it finds the caller in your CRM while the phone rings.</p>
      </form>

      {contacts.length > 0 ? (
        <section className="calls-recent" aria-label="Recent">
          <div className="dialer-section">Recent</div>
          <ul className="calls-recent-list">
            {contacts.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="calls-recent-row"
                  disabled={busy}
                  title={`Call ${c.name}`}
                  onClick={() => onDial(c.phone)}
                >
                  <span className="calls-recent-identity">
                    <span className="calls-recent-name">{c.name}</span>
                    <span className="calls-recent-meta">
                      {c.company} · <span className="calls-recent-phone">{displayPhone(c.phone)}</span>
                    </span>
                  </span>
                  <Phone aria-hidden size={14} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {error ? <div className="err">{error}</div> : null}
    </div>
  );
}
