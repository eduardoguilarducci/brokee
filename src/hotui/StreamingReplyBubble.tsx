import { RichMessage } from "../components/RichMessage";
import { useStreamingReply } from "./streamingReplyStore";

/** Plain-text assistant tokens. Markdown runs once on the committed chat line. */
export function StreamingReplyBubble({ who }: { who: string }) {
  const streaming = useStreamingReply();
  if (!streaming.active || !streaming.text) return null;
  return (
    <div className="bubble agent">
      <div className="who">{who}</div>
      <RichMessage text={streaming.text} rich={false} />
    </div>
  );
}
