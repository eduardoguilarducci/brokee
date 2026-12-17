/**
 * Why did the call end? Helpers that let Amor tell the broker who closed a call
 * and warn early when the other side's audio never reaches Amor (a voicemail
 * or a carrier recording answers, then hangs up by itself about 20 s later).
 */

/** A call event that names another call than the one on screen is stale. */
export function isStaleCallEvent(eventCallId: string | undefined, currentCallId: string | undefined): boolean {
  return !!eventCallId && !!currentCallId && eventCallId !== currentCallId;
}

export type CallEndInput = {
  eventType: "call.terminated" | "call.failed";
  /** The broker asked Amor to hang up this call (button or "hang up" command). */
  endedHere: boolean;
  /** When the call was answered, or null if it never was. */
  answeredAtMs: number | null;
  endedAtMs: number;
  /** Reason from the backend, for failed calls. */
  reason?: string;
};

export function formatTalkTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Short, plain reason shown on the ended call and in the chat. */
export function describeCallEnd(input: CallEndInput): string {
  if (input.eventType === "call.failed") {
    return input.reason ? `Call failed: ${input.reason}` : "Call failed.";
  }
  if (input.endedHere) return "You ended the call.";
  if (input.answeredAtMs == null) return "The call ended before it was answered.";
  const talk = formatTalkTime(input.endedAtMs - input.answeredAtMs);
  return `The other side hung up after ${talk}.`;
}

/** Seconds of answered call with no audio from the other side before Amor warns. */
export const SILENT_REMOTE_AFTER_MS = 6_000;

/**
 * Drives a warning only. Missing audio must never end the call.
 * True when the call has been answered for a while but the backend has not
 * received a single audio frame from the other side.
 */
export function remoteAudioMissing(
  rxFrames: number | undefined,
  answeredAtMs: number | null,
  nowMs: number,
): boolean {
  if (answeredAtMs == null || typeof rxFrames !== "number") return false;
  return rxFrames === 0 && nowMs - answeredAtMs >= SILENT_REMOTE_AFTER_MS;
}

export const SILENT_REMOTE_WARNING =
  "Amor isn't receiving any audio from the other side of this call. " +
  "If a voicemail or a carrier recording answered, it will hang up by itself in about 20 seconds.";
