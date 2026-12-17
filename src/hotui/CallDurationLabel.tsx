import { useEffect, useState } from "react";
import { formatDuration } from "./formatDuration";

type Props = {
  /** Epoch ms when the connected timer should start; null = show placeholder. */
  startMs: number | null;
  /** When set, freeze the label at this end instant (ended / failed call). */
  endMs?: number | null;
  /** True while the call is live and the clock should tick. */
  ticking: boolean;
  placeholder?: string;
  className?: string;
  /** Two-digit minutes ("00:07"), as the call card shows the clock. */
  clock?: boolean;
};

/**
 * Domain passes stable start/end anchors; HotUI owns the 1 Hz tick so the
 * session hook does not re-render the shell every second.
 */
export function CallDurationLabel({
  startMs,
  endMs = null,
  ticking,
  placeholder = "0:00",
  className,
  clock = false,
}: Props) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!ticking || startMs == null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ticking, startMs]);

  if (startMs == null) {
    return <span className={className}>{placeholder}</span>;
  }

  const end = endMs != null ? endMs : now;
  const raw = formatDuration(Math.max(0, end - startMs));
  const label = clock ? raw.padStart(5, "0") : raw;
  return <span className={className}>{label}</span>;
}
