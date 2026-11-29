type Props = {
  remoteNumber: string;
  customerName?: string | null;
  direction?: string;
  state: string;
  durationLabel: string;
  muted?: boolean;
  ptt?: boolean;
  txState?: string;
  agentReply?: string;
  busy?: boolean;
  onMute: () => void;
  onHangup: () => void;
  onPTTStart: () => void;
  onPTTEnd: () => void;
};

export function CallHeader({
  remoteNumber,
  customerName,
  direction = "OUTBOUND",
  state,
  durationLabel,
  muted,
  ptt,
  txState,
  agentReply,
  busy,
  onMute,
  onHangup,
  onPTTStart,
  onPTTEnd,
}: Props) {
  const connected = state === "ESTABLISHED";
  return (
    <header className="call-header workspace-header no-drag">
      <div className="call-title">
        <div className="call-identity">
          <strong>{customerName || remoteNumber || "Active call"}</strong>
          {customerName ? <span className="remote-phone">{remoteNumber}</span> : null}
        </div>
        <span className="meta">
          {direction} · {state}
          {connected ? ` · ${durationLabel}` : ""}
          {muted ? " · muted" : ""}
          {ptt ? " · PTT" : ""}
        </span>
      </div>
      <div className="call-header-actions">
        <button type="button" className="btn" disabled={busy} onClick={onMute}>
          {muted ? "Unmute" : "Mute"}
        </button>
        <button
          type="button"
          className="btn"
          onMouseDown={onPTTStart}
          onMouseUp={onPTTEnd}
          onMouseLeave={() => {
            if (ptt) onPTTEnd();
          }}
          onTouchStart={onPTTStart}
          onTouchEnd={onPTTEnd}
        >
          {ptt ? "PTT…" : "Hold PTT"}
        </button>
        <button type="button" className="btn danger" disabled={busy} onClick={onHangup}>
          End
        </button>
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
