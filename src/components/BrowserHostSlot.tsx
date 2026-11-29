import { useEffect, useRef } from "react";

type Props = {
  active: boolean;
  label?: string;
};

/**
 * Reserves a content-box for Electron WebContentsView (BrowserHost).
 * Reports bounds to main so the real browser overlay sits over this slot.
 */
export function BrowserHostSlot({ active, label = "Agent browser" }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) {
      void window.companion?.setBrowserOverlayBounds?.(null);
      return;
    }
    const el = ref.current;
    if (!el) return;

    const report = () => {
      const rect = el.getBoundingClientRect();
      void window.companion?.setBrowserOverlayBounds?.({
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
    };

    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener("resize", report);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", report);
      void window.companion?.setBrowserOverlayBounds?.(null);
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
