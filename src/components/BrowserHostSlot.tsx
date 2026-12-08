import { useEffect, useRef } from "react";

type Props = {
  active: boolean;
  label?: string;
};

type OverlayBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Ignore sub-pixel / 1–2px layout thrash that would rebind WebContentsView. */
const BOUNDS_TOLERANCE_PX = 2;

function nearlySame(a: OverlayBounds, b: OverlayBounds, tol = BOUNDS_TOLERANCE_PX): boolean {
  return (
    Math.abs(a.x - b.x) <= tol &&
    Math.abs(a.y - b.y) <= tol &&
    Math.abs(a.width - b.width) <= tol &&
    Math.abs(a.height - b.height) <= tol
  );
}

/**
 * Reserves a content-box for Electron WebContentsView (BrowserHost).
 * Reports bounds to main so the real browser overlay sits over this slot.
 *
 * Stability rules (blink prevention):
 * - Skip duplicate / near-duplicate IPC when bounds are unchanged.
 * - Debounce hide when becoming inactive so remounts don't flash.
 * - Never clear overlay on effect cleanup while still active.
 */
export function BrowserHostSlot({ active, label = "Agent browser" }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const lastBoundsRef = useRef<OverlayBounds | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const reportTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearHideTimer = () => {
      if (hideTimerRef.current != null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
    const clearReportTimer = () => {
      if (reportTimerRef.current != null) {
        window.clearTimeout(reportTimerRef.current);
        reportTimerRef.current = null;
      }
    };

    if (!active) {
      clearHideTimer();
      clearReportTimer();
      hideTimerRef.current = window.setTimeout(() => {
        lastBoundsRef.current = null;
        void window.companion?.setBrowserOverlayBounds?.(null);
        hideTimerRef.current = null;
      }, 120);
      return () => {
        clearHideTimer();
        clearReportTimer();
      };
    }

    clearHideTimer();
    const el = ref.current;
    if (!el) return;

    let raf = 0;
    const publish = (bounds: OverlayBounds) => {
      const prev = lastBoundsRef.current;
      if (prev && nearlySame(prev, bounds)) return;
      lastBoundsRef.current = bounds;
      void window.companion?.setBrowserOverlayBounds?.(bounds);
    };

    const report = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        // Coalesce ResizeObserver bursts (log growth, subtitle wrap, etc.).
        clearReportTimer();
        reportTimerRef.current = window.setTimeout(() => {
          reportTimerRef.current = null;
          const rect = el.getBoundingClientRect();
          const bounds: OverlayBounds = {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
          if (bounds.width < 2 || bounds.height < 2) return;
          publish(bounds);
        }, 48);
      });
    };

    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener("resize", report);
    return () => {
      window.cancelAnimationFrame(raf);
      clearReportTimer();
      ro.disconnect();
      window.removeEventListener("resize", report);
      // Keep overlay up across remounts; hide only when `active` flips false.
    };
  }, [active]);

  return (
    <div
      ref={ref}
      className="browser-host-slot no-drag"
      aria-label={label}
      data-active={active ? "true" : "false"}
    >
      {!active ? <div className="sub">Browser idle</div> : null}
    </div>
  );
}
