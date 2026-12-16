import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";

/**
 * A click is a short press with almost no travel.
 * Trackpads report several pixels of jitter — treat that as a click, not a drag,
 * or the window starts sliding and queued moves keep going after release.
 */
const DRAG_THRESHOLD_PX = 22;

/**
 * Click opens the panel; a clear drag moves the frameless window.
 * Deltas are sent (not invoked) once per frame so the window tracks the pointer
 * and stops the moment the pointer is released.
 */
export function useFloatDrag(onOpen: () => void) {
  const gesture = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    dragging: boolean;
  } | null>(null);
  const pending = useRef({ dx: 0, dy: 0, raf: 0 });
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  return useMemo(
    () => ({
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.classList.add("is-pressed");
        if (pending.current.raf) {
          cancelAnimationFrame(pending.current.raf);
          pending.current.raf = 0;
        }
        pending.current.dx = 0;
        pending.current.dy = 0;
        gesture.current = {
          pointerId: e.pointerId,
          startX: e.screenX,
          startY: e.screenY,
          lastX: e.screenX,
          lastY: e.screenY,
          dragging: false,
        };
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        const g = gesture.current;
        if (!g || g.pointerId !== e.pointerId) return;

        if (!g.dragging) {
          const traveled = Math.hypot(e.screenX - g.startX, e.screenY - g.startY);
          if (traveled < DRAG_THRESHOLD_PX) return;
          g.dragging = true;
          g.lastX = e.screenX;
          g.lastY = e.screenY;
          e.currentTarget.classList.add("is-dragging");
          e.currentTarget.classList.remove("is-pressed");
          return;
        }

        const dx = e.screenX - g.lastX;
        const dy = e.screenY - g.lastY;
        g.lastX = e.screenX;
        g.lastY = e.screenY;
        if (dx === 0 && dy === 0) return;

        pending.current.dx += dx;
        pending.current.dy += dy;
        if (pending.current.raf) return;
        pending.current.raf = requestAnimationFrame(() => {
          const outX = pending.current.dx;
          const outY = pending.current.dy;
          pending.current.dx = 0;
          pending.current.dy = 0;
          pending.current.raf = 0;
          if (!gesture.current?.dragging) return;
          if (outX !== 0 || outY !== 0) window.companion?.moveBy?.(outX, outY);
        });
      },
      onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
        const g = gesture.current;
        if (!g || g.pointerId !== e.pointerId) return;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        e.currentTarget.classList.remove("is-pressed", "is-dragging");

        const wasDragging = g.dragging;
        gesture.current = null;
        if (pending.current.raf) cancelAnimationFrame(pending.current.raf);
        pending.current.raf = 0;
        const outX = pending.current.dx;
        const outY = pending.current.dy;
        pending.current.dx = 0;
        pending.current.dy = 0;

        if (wasDragging) {
          if (outX !== 0 || outY !== 0) window.companion?.moveBy?.(outX, outY);
          return;
        }
        onOpenRef.current();
      },
      onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => {
        e.currentTarget.classList.remove("is-pressed", "is-dragging");
        gesture.current = null;
        if (pending.current.raf) cancelAnimationFrame(pending.current.raf);
        pending.current.raf = 0;
        pending.current.dx = 0;
        pending.current.dy = 0;
      },
    }),
    [],
  );
}
