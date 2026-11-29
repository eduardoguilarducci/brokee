import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { normalizeE164 } from "../agent/voiceeShortcuts";
import { Button } from "./ui";

const QUICK_PROMPTS = [
  "Call Alice",
  "open https://example.com",
  "status",
  "mute",
  "hang up",
] as const;

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  busy?: boolean;
  voiceListening?: boolean;
  voiceSupported?: boolean;
  onVoiceToggle?: () => void;
  placeholder?: string;
  showChips?: boolean;
  autoFocus?: boolean;
  /** When true, show E.164 dial field above the command input. */
  showDial?: boolean;
  /** Disable companion mic while telephone audio owns the microphone. */
  voiceDisabled?: boolean;
  voiceDisabledReason?: string;
};

function normalizeTypedNumber(raw: string): string | null {
  return normalizeE164(raw);
}

export function Composer({
  value,
  onChange,
  onSubmit,
  busy = false,
  voiceListening = false,
  voiceSupported = true,
  onVoiceToggle,
  placeholder = "Ask the companion…",
  showChips = true,
  autoFocus = false,
  showDial = true,
  voiceDisabled = false,
  voiceDisabledReason = "Voice commands are unavailable during an active call.",
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dialRef = useRef<HTMLInputElement>(null);
  const [dial, setDial] = useState("");

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = value.trim();
    if (!text || busy) return;
    onSubmit(text);
  }

  function submitDial(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    const phone = normalizeTypedNumber(dial);
    if (!phone) {
      dialRef.current?.focus();
      return;
    }
    onSubmit(`call ${phone}`);
    setDial("");
  }

  return (
    <div className="composer no-drag">
      {showDial ? (
        <form className="dial-row" onSubmit={submitDial}>
          <input
            ref={dialRef}
            className="input dial-input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={dial}
            onChange={(e) => setDial(e.target.value)}
            placeholder="Number E.164 — e.g. +5511999998888"
            disabled={busy}
            aria-label="Phone number to dial"
          />
          <Button
            variant="primary"
            type="submit"
            disabled={busy || !normalizeTypedNumber(dial)}
            title="Place call to this number"
          >
            Call
          </Button>
        </form>
      ) : null}

      {showChips ? (
        <div className="chips" role="list">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => {
                onChange(prompt);
                onSubmit(prompt);
              }}
            >
              {prompt}
            </button>
          ))}
        </div>
      ) : null}

      <form className="composer-row" onSubmit={submit}>
        <input
          ref={inputRef}
          className="input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={voiceListening ? "Listening…" : placeholder}
          disabled={busy && !voiceListening}
          aria-label="Companion command"
        />
        {onVoiceToggle ? (
          <Button
            type="button"
            variant="mic"
            active={voiceListening}
            className={voiceDisabled ? "disabled" : undefined}
            onClick={() => {
              if (voiceDisabled) return;
              onVoiceToggle();
            }}
            disabled={!voiceSupported || busy || voiceDisabled}
            title={
              voiceDisabled
                ? voiceDisabledReason
                : !voiceSupported
                  ? "Speech recognition unavailable"
                  : voiceListening
                    ? "Stop listening"
                    : "Talk to companion"
            }
            aria-pressed={voiceListening}
            aria-disabled={voiceDisabled || !voiceSupported || busy}
            aria-label={voiceListening ? "Stop listening" : "Talk to companion"}
          >
            {voiceListening ? <Square aria-hidden size={14} /> : <Mic aria-hidden size={16} />}
          </Button>
        ) : null}
        <Button variant="primary" type="submit" disabled={busy || !value.trim()}>
          Send
        </Button>
      </form>
    </div>
  );
}
