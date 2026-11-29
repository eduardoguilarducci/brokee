import { useMemo } from "react";
import { useFollowLiveScroll } from "../hooks/useFollowLiveScroll";
import { EmptyState } from "./ui";

export type TranscriptLine = {
  key: string;
  direction: string;
  text: string;
  final: boolean;
  simulated?: boolean;
  startMs?: number;
  language?: string;
};

type Props = {
  lines: TranscriptLine[];
  customerLabel?: string;
  emptyMessage?: string;
};

function formatTs(startMs?: number): string {
  if (startMs == null || Number.isNaN(startMs)) return "";
  const sec = Math.max(0, Math.floor(Number(startMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function LiveTranscript({
  lines,
  customerLabel = "CUSTOMER",
  emptyMessage = "Waiting for live transcripts…",
}: Props) {
  const contentKey = useMemo(
    () =>
      lines
        .map((l) => `${l.key}:${l.text.length}:${l.final ? 1 : 0}`)
        .join("|"),
    [lines],
  );

  const { containerRef, sentinelRef, followLive, unreadFinals, jumpToLive } =
    useFollowLiveScroll({ contentKey, enabled: true });

  return (
    <div className="live-transcript">
      <div
        ref={containerRef}
        className="transcript-scroll no-drag"
        role="log"
        aria-relevant="additions"
        aria-live="off"
      >
        {lines.length === 0 ? (
          <div className="empty-transcript">
            <EmptyState title="Live transcript" description={emptyMessage} />
          </div>
        ) : (
          lines.map((l) => {
            const isLocal = l.direction === "TX";
            const who = isLocal ? "YOU" : customerLabel;
            const ts = formatTs(l.startMs);
            return (
              <div
                key={l.key}
                className={`line ${isLocal ? "tx local" : "rx remote"} ${l.final ? "" : "partial"}`}
              >
                <div className="who">
                  <span className="speaker-label">{who}</span>
                  {ts ? <span className="time">{ts}</span> : null}
                  {l.language ? <span className="lang">{l.language}</span> : null}
                  {l.simulated ? <span className="sim">simulated</span> : null}
                  {!l.final ? <span className="partial-badge">live</span> : null}
                </div>
                <div className="line-text">{l.text}</div>
              </div>
            );
          })
        )}
        <div ref={sentinelRef} className="transcript-sentinel" aria-hidden />
      </div>
      {!followLive ? (
        <button type="button" className="jump-live" onClick={jumpToLive}>
          Jump to live
          {unreadFinals > 0 ? ` · ${unreadFinals} new` : ""}
        </button>
      ) : null}
    </div>
  );
}
