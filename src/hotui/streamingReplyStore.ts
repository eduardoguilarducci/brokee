import { useSyncExternalStore } from "react";

/** Who the in-flight assistant text belongs to. Final chat commits stay on the domain chat log. */
export type StreamingReplySource = "main" | "navigator";

export type StreamingReplyState = {
  active: boolean;
  text: string;
  source: StreamingReplySource;
};

const EMPTY: StreamingReplyState = { active: false, text: "", source: "main" };

/** Paint at most ~20 times a second. Working text updates on every chunk. */
const MIN_NOTIFY_MS = 50;

/** Latest text (may be ahead of the published snapshot between throttled paints). */
let working: StreamingReplyState = EMPTY;
/** Snapshot returned by getSnapshot — only changes when listeners are notified. */
let published: StreamingReplyState = EMPTY;
const listeners = new Set<() => void>();
let lastNotify = 0;
let epoch = 0;
let scheduled = false;

function emit(): void {
  for (const listener of listeners) listener();
}

function publish(): void {
  epoch += 1;
  scheduled = false;
  lastNotify = Date.now();
  published = working;
  emit();
}

function schedulePublish(): void {
  if (scheduled) return;
  scheduled = true;
  const token = epoch;
  const wait = Math.max(0, MIN_NOTIFY_MS - (Date.now() - lastNotify));
  const fire = () => {
    if (token !== epoch) return;
    publish();
  };
  if (typeof requestAnimationFrame !== "function") {
    if (wait === 0) fire();
    else setTimeout(fire, wait);
    return;
  }
  setTimeout(() => {
    if (token !== epoch) return;
    requestAnimationFrame(fire);
  }, wait);
}

export function getStreamingReply(): StreamingReplyState {
  return published;
}

export function subscribeStreamingReply(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function appendStreamingReply(
  chunk: string,
  source: StreamingReplySource = "main",
): void {
  if (!chunk) return;
  const starting = !working.active || working.source !== source;
  if (starting) {
    working = { active: true, text: chunk, source };
    // First paint of a turn should not wait on the throttle.
    publish();
    return;
  }
  working = { ...working, text: working.text + chunk };
  schedulePublish();
}

export function setStreamingReply(
  text: string,
  source: StreamingReplySource = working.source,
): void {
  const next: StreamingReplyState = {
    active: text.length > 0,
    text,
    source,
  };
  if (
    next.active === working.active &&
    next.text === working.text &&
    next.source === working.source
  ) {
    return;
  }
  working = next;
  publish();
}

export function clearStreamingReply(): void {
  if (!working.active && working.text === "" && working.source === "main") return;
  working = EMPTY;
  publish();
}

export function useStreamingReply(): StreamingReplyState {
  return useSyncExternalStore(subscribeStreamingReply, getStreamingReply, getStreamingReply);
}
