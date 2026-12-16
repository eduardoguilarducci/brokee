/**
 * Live transcription partials live in HotUI so socket chatter does not
 * re-render Domain / Chrome (shell, toolbar, gazes, markdown).
 */

import { useSyncExternalStore } from "react";
import type { TranscriptLine } from "../components/LiveTranscript";

type Listener = () => void;

const listeners = new Set<Listener>();
let partials: Record<string, TranscriptLine> = {};
let version = 0;

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

export function getTranscriptPartials(): Record<string, TranscriptLine> {
  return partials;
}

export function setTranscriptPartial(line: TranscriptLine): void {
  const prev = partials[line.direction];
  if (
    prev &&
    prev.text === line.text &&
    prev.final === line.final &&
    prev.startMs === line.startMs &&
    prev.language === line.language &&
    prev.simulated === line.simulated
  ) {
    return;
  }
  partials = { ...partials, [line.direction]: line };
  emit();
}

export function clearTranscriptPartial(direction: string): void {
  if (!(direction in partials)) return;
  const next = { ...partials };
  delete next[direction];
  partials = next;
  emit();
}

export function clearAllTranscriptPartials(): void {
  if (Object.keys(partials).length === 0) return;
  partials = {};
  emit();
}

export function subscribeTranscriptPartials(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Stable snapshot key so useSyncExternalStore sees changes. */
function getPartialsVersion(): number {
  return version;
}

export function useTranscriptPartials(): TranscriptLine[] {
  useSyncExternalStore(
    subscribeTranscriptPartials,
    getPartialsVersion,
    getPartialsVersion,
  );
  return Object.values(partials);
}

export function mergeTranscriptLines(
  finals: TranscriptLine[],
  livePartials: TranscriptLine[],
): TranscriptLine[] {
  if (livePartials.length === 0) return finals;
  const withoutLive = finals.filter((l) => l.final);
  return [...withoutLive, ...livePartials];
}
