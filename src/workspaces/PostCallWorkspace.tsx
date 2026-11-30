import type { ReactNode } from "react";
import type { CallView, CustomerProfile, InsightsSnapshot, Quote, QuoteCompare } from "../api/client";
import { LiveTranscript, type TranscriptLine } from "../components/LiveTranscript";
import { Badge } from "../components/ui";

type Props = {
  terminalCall: CallView;
  profile: CustomerProfile | null;
  lines: TranscriptLine[];
  insights: InsightsSnapshot | null;
  quotes: Quote[];
  compare: QuoteCompare | null;
  composer: ReactNode;
  onDismiss: () => void;
};

export function PostCallWorkspace({
  terminalCall,
  profile,
  lines,
  insights,
  quotes,
  compare,
  composer,
  onDismiss,
}: Props) {
  return (
    <div className="post-call-body no-drag">
      <strong>Post-call summary</strong>
      <div className="sub">
        {terminalCall.destination} · {terminalCall.state}
        {terminalCall.failReason ? ` · ${terminalCall.failReason}` : ""}
        {terminalCall.transcriptionStatus
          ? ` · transcript: ${terminalCall.transcriptionStatus}`
          : ""}
      </div>
      {profile?.fullName ? <div className="sub">Customer: {profile.fullName}</div> : null}
      <div className="post-call-transcript">
        <LiveTranscript
          lines={lines}
          customerLabel={profile?.fullName || "CUSTOMER"}
          emptyMessage="No transcript segments captured."
        />
      </div>
      {insights ? (
        <div className="quote">
          <Badge tone="info">SIMULATED</Badge>
          <p>{insights.summary}</p>
          <div className="sub">Actions: {insights.actionItems.join(" · ")}</div>
        </div>
      ) : (
        <div className="sub">Generating insights from finals…</div>
      )}
      {(compare?.quotes || quotes).length > 0 ? (
        <div className="quote">
          <strong>Quotes reviewed</strong>
          <div className="sub">{(compare?.quotes || quotes).length} simulated fixtures</div>
        </div>
      ) : null}
      {composer}
      <button type="button" className="btn primary" onClick={onDismiss}>
        Back to home
      </button>
    </div>
  );
}
