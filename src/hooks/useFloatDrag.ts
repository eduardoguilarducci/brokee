import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";

const DRAG_THRESHOLD_PX = 5;

/**
 * Click opens the panel; drag past a small threshold moves the frameless window.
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

  return useMemo(
    () => ({
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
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
        }

        const dx = e.screenX - g.lastX;
        const dy = e.screenY - g.lastY;
        g.lastX = e.screenX;
        g.lastY = e.screenY;
        if (dx !== 0 || dy !== 0) {
          void window.companion?.moveBy?.(dx, dy);
        }
      },
      onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
        const g = gesture.current;
        if (!g || g.pointerId !== e.pointerId) return;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const wasDragging = g.dragging;
        gesture.current = null;
        if (!wasDragging) onOpen();
      },
      onPointerCancel: () => {
        gesture.current = null;
      },
    }),
    [onOpen],
  );
}
