import type { ReactNode } from "react";
import { formatUsPhone, phoneDigits } from "../crm/phone";

type Props = {
  remoteNumber: string;
  customerName?: string | null;
  state: string;
  durationLabel: ReactNode;
  muted?: boolean;
  onHold?: boolean;
};

function initials(name?: string | null): string {
  if (!name?.trim()) return "?";
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/** "+1 (512) 555-0142" for US numbers, as the prototype shows them; anything else as dialed. */
export function displayPhone(raw: string): string {
  const d = phoneDigits(raw);
  const us = d.length === 11 && d.startsWith("1");
  if (us || (d.length === 10 && !raw.trim().startsWith("+"))) return `+1 ${formatUsPhone(d)}`;
  return raw;
}

function stateLabel(state: string): { text: string; tone: "ring" | "live" | "end" } {
  if (state === "ESTABLISHED") return { text: "Connected", tone: "live" };
  if (["TERMINATED", "FAILED", "TERMINATING"].includes(state)) return { text: "Ended", tone: "end" };
  return { text: "Ringing", tone: "ring" };
}

/**
 * Who is on the call, as in the Goal 1 prototype: initials (or "?" until the
 * CRM names them), name, number, and the call state with its clock.
 */
export function CallHeader({ remoteNumber, customerName, state, durationLabel, muted, onHold }: Props) {
  const s = stateLabel(state);
  const extra = s.tone === "live" ? [muted ? "muted" : null, onHold ? "on hold" : null].filter(Boolean).join(" · ") : "";
  return (
    <header className="call-card no-drag" aria-label="Call">
      <div className={`call-card-avatar${customerName ? " is-found" : ""}`} aria-hidden>
        {initials(customerName)}
      </div>
      <div className="call-card-identity">
        <div className="call-card-name">{customerName || "Unknown caller"}</div>
        <div className="call-card-number">{remoteNumber ? displayPhone(remoteNumber) : "—"}</div>
      </div>
      <div className="call-card-trailing">
        <div className={`call-card-state is-${s.tone}`}>
          {s.text}
          {extra ? <span className="call-card-extra"> · {extra}</span> : null}
        </div>
        <div className="call-card-clock" aria-live="off">
          {s.tone === "ring" ? "00:00" : durationLabel}
        </div>
      </div>
    </header>
  );
}
