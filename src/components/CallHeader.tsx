import { Badge } from "./ui";

type Props = {
  remoteNumber: string;
  customerName?: string | null;
  direction?: string;
  state: string;
  contextLabel?: string | null;
  muted?: boolean;
  ptt?: boolean;
  txState?: string;
  agentReply?: string;
};

export function CallHeader({
  remoteNumber,
  customerName,
  direction = "OUTBOUND",
  state,
  contextLabel,
  muted,
  ptt,
  txState,
  agentReply,
}: Props) {
  const connected = state === "ESTABLISHED";
  const context =
    contextLabel ||
    (connected ? "On a call" : state.replace(/_/g, " ").toLowerCase());

  return (
    <header className="call-header call-status-header no-drag">
      <div className="call-status-leading">
        <span
          className={`call-status-dot${connected ? " live" : ""}`}
          aria-hidden
        />
        <div className="call-status-copy">
          <div className="call-status-title">
            {context}
            {customerName ? (
              <span className="call-status-sep"> · </span>
            ) : null}
            {customerName ? (
              <span className="call-status-customer">{customerName}</span>
            ) : null}
          </div>
          <div className="meta call-status-meta">
            {direction} · {state}
            {muted ? " · muted" : ""}
            {ptt ? " · hold" : ""}
            {!customerName && remoteNumber ? ` · ${remoteNumber}` : ""}
          </div>
        </div>
      </div>

      <div className="call-status-trailing">
        {connected ? <Badge tone="info">LIVE</Badge> : <Badge>{state}</Badge>}
      </div>

      {(txState || agentReply) && (
        <div className="sub call-header-sub">
          {txState ? `Transcript: ${txState}` : null}
          {agentReply
            ? ` · AI: ${agentReply.replace(/\s+/g, " ").slice(0, 120)}${
                agentReply.length > 120 ? "…" : ""
              }`
            : null}
        </div>
      )}
    </header>
  );
}
