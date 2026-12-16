import {
  Grid3X3,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  SquarePen,
} from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "./ui";

type Props = {
  durationLabel: ReactNode;
  muted: boolean;
  ptt: boolean;
  busy: boolean;
  notesOpen: boolean;
  keypadOpen: boolean;
  connected: boolean;
  /** Call already ended — End becomes Done and live controls disable. */
  ended?: boolean;
  onMute: () => void;
  onHangup: () => void;
  onPTTStart: () => void;
  onPTTEnd: () => void;
  onToggleNotes: () => void;
  onToggleKeypad: () => void;
};

export function CallControlsBar({
  durationLabel,
  muted,
  ptt,
  busy,
  notesOpen,
  keypadOpen,
  connected,
  ended = false,
  onMute,
  onHangup,
  onPTTStart,
  onPTTEnd,
  onToggleNotes,
  onToggleKeypad,
}: Props) {
  return (
    <footer className="call-controls-bar no-drag" aria-label="Call controls">
      <div className="call-controls-actions">
        <button
          type="button"
          className={`call-control-btn${ptt ? " on" : ""}`}
          disabled={busy || ended}
          aria-pressed={ptt}
          aria-label={ptt ? "Release hold" : "Hold"}
          title={ptt ? "Release hold (PTT)" : "Hold (PTT)"}
          onMouseDown={ended ? undefined : onPTTStart}
          onMouseUp={ended ? undefined : onPTTEnd}
          onMouseLeave={() => {
            if (!ended && ptt) onPTTEnd();
          }}
          onTouchStart={ended ? undefined : onPTTStart}
          onTouchEnd={ended ? undefined : onPTTEnd}
        >
          <Pause aria-hidden size={18} />
          <span>Hold</span>
        </button>

        <button
          type="button"
          className={`call-control-btn${muted ? " on" : ""}`}
          disabled={busy || ended}
          aria-pressed={muted}
          aria-label={muted ? "Unmute" : "Mute"}
          title={muted ? "Unmute" : "Mute"}
          onClick={onMute}
        >
          {muted ? <MicOff aria-hidden size={18} /> : <Mic aria-hidden size={18} />}
          <span>{muted ? "Unmute" : "Mute"}</span>
        </button>

        <button
          type="button"
          className={`call-control-btn${keypadOpen ? " on" : ""}`}
          aria-pressed={keypadOpen}
          aria-label="Keypad"
          title="Keypad"
          onClick={onToggleKeypad}
        >
          <Grid3X3 aria-hidden size={18} />
          <span>Keypad</span>
        </button>

        <button
          type="button"
          className={`call-control-btn${notesOpen ? " on" : ""}`}
          aria-pressed={notesOpen}
          aria-label="Notes"
          title="Notes"
          onClick={onToggleNotes}
        >
          <SquarePen aria-hidden size={18} />
          <span>Notes</span>
        </button>
      </div>

      <div className="call-controls-end">
        <IconButton
          label={ended ? "Done — back to dialer" : "End call"}
          className="call-end-btn"
          disabled={busy}
          onClick={onHangup}
        >
          <PhoneOff aria-hidden size={22} />
        </IconButton>
        <div className="call-timer" aria-live="polite">
          <span className={`call-timer-dot${connected ? " live" : ""}`} aria-hidden />
          <span className="call-timer-value">
            {ended ? durationLabel : connected ? durationLabel : "—:—"}
          </span>
        </div>
      </div>
    </footer>
  );
}
