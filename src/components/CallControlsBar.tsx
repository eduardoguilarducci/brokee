type Props = {
  muted: boolean;
  ptt: boolean;
  busy: boolean;
  /** Call already ended — End becomes Done and live controls disable. */
  ended?: boolean;
  onMute: () => void;
  onHangup: () => void;
  onPTTStart: () => void;
  onPTTEnd: () => void;
};

/** Mute, Hold and End call, centered under the transcript as in the Goal 1 prototype. */
export function CallControlsBar({ muted, ptt, busy, ended = false, onMute, onHangup, onPTTStart, onPTTEnd }: Props) {
  return (
    <footer className="call-ctrls no-drag" aria-label="Call controls">
      <button
        type="button"
        className={`btn${muted ? " is-on" : ""}`}
        disabled={busy || ended}
        aria-pressed={muted}
        onClick={onMute}
      >
        {muted ? "Unmute" : "Mute"}
      </button>
      <button
        type="button"
        className={`btn${ptt ? " is-on" : ""}`}
        disabled={busy || ended}
        aria-pressed={ptt}
        title="Hold while pressed"
        onMouseDown={ended ? undefined : onPTTStart}
        onMouseUp={ended ? undefined : onPTTEnd}
        onMouseLeave={() => {
          if (!ended && ptt) onPTTEnd();
        }}
        onTouchStart={ended ? undefined : onPTTStart}
        onTouchEnd={ended ? undefined : onPTTEnd}
      >
        Hold
      </button>
      <button type="button" className={`btn ${ended ? "primary" : "call-end"}`} disabled={busy} onClick={onHangup}>
        {ended ? "Done" : "End call"}
      </button>
    </footer>
  );
}
