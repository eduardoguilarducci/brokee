/**
 * Shared pointer sampler for avatar gaze.
 * One IPC poll for the whole window (~12 Hz) instead of N CompanionAvatar loops.
 */

export type GazePoint = { x: number; y: number };

const IPC_INTERVAL_MS = 80; // ~12.5 Hz
const listeners = new Set<() => void>();

let cursor: GazePoint | null = null;
let raf = 0;
let ipcInFlight = false;
let lastIpcAt = 0;
let pointerAttached = false;

function emit(): void {
  for (const listener of listeners) listener();
}

function onPointerMove(e: PointerEvent): void {
  cursor = { x: e.clientX, y: e.clientY };
  emit();
}

function sampleElectronCursor(): void {
  const api = window.companion;
  if (!api?.getCursorClientPoint || ipcInFlight) return;
  const now = performance.now();
  if (now - lastIpcAt < IPC_INTERVAL_MS) return;
  lastIpcAt = now;
  ipcInFlight = true;
  void api
    .getCursorClientPoint()
    .then((point) => {
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
        cursor = { x: point.x, y: point.y };
        emit();
      }
    })
    .catch(() => {
      /* preload may be absent in pure browser preview */
    })
    .finally(() => {
      ipcInFlight = false;
    });
}

function tick(): void {
  sampleElectronCursor();
  raf = requestAnimationFrame(tick);
}

function ensureRunning(): void {
  if (listeners.size === 0) return;
  if (!pointerAttached) {
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    pointerAttached = true;
  }
  if (!raf) {
    sampleElectronCursor();
    raf = requestAnimationFrame(tick);
  }
}

function maybeStop(): void {
  if (listeners.size > 0) return;
  if (raf) {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  if (pointerAttached) {
    window.removeEventListener("pointermove", onPointerMove);
    pointerAttached = false;
  }
}

export function getGazeCursor(): GazePoint | null {
  return cursor;
}

export function subscribeGazeCursor(listener: () => void): () => void {
  listeners.add(listener);
  ensureRunning();
  return () => {
    listeners.delete(listener);
    maybeStop();
  };
}
