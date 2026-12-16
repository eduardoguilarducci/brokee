import { useMemo } from "react";
import { useFollowLiveScroll } from "../hooks/useFollowLiveScroll";
import { mergeTranscriptLines, useTranscriptPartials } from "../hotui";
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
  agentLabel?: string;
  emptyMessage?: string;
};

function formatTs(startMs?: number): string {
  if (startMs == null || Number.isNaN(startMs)) return "";
  const sec = Math.max(0, Math.floor(Number(startMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function firstName(label: string): string {
  const part = label.trim().split(/\s+/)[0];
  return part || label;
}

export function LiveTranscript({
  lines,
  customerLabel = "Customer",
  agentLabel = "Amor (you)",
  emptyMessage = "Waiting for live transcripts…",
}: Props) {
  const partials = useTranscriptPartials();
  const merged = useMemo(
    () => mergeTranscriptLines(lines, partials),
    [lines, partials],
  );

  const contentKey = useMemo(
    () =>
      merged
        .map((l) => `${l.key}:${l.text.length}:${l.final ? 1 : 0}`)
        .join("|"),
    [merged],
  );

  const { containerRef, sentinelRef, followLive, unreadFinals, jumpToLive } =
    useFollowLiveScroll({ contentKey, enabled: true });

  const customerWho = firstName(customerLabel);

  return (
    <div className="live-transcript">
      <div
        ref={containerRef}
        className="transcript-scroll no-drag"
        role="log"
        aria-relevant="additions"
        aria-live="off"
      >
        {merged.length === 0 ? (
          <div className="empty-transcript">
            <EmptyState title="Live transcription" description={emptyMessage} />
          </div>
        ) : (
          merged.map((l, index) => {
            const isLocal = l.direction === "TX";
            const who = isLocal ? agentLabel : customerWho;
            const ts = formatTs(l.startMs);
            const isLatest = index === merged.length - 1;
            return (
              <div
                key={l.key}
                className={[
                  "line",
                  "transcript-bubble",
                  isLocal ? "tx local" : "rx remote",
                  l.final ? "" : "partial",
                  isLatest && isLocal ? "latest" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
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
