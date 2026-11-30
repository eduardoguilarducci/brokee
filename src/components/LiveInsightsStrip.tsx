import {
  Handshake,
  Shield,
  Sparkles,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import type { InsightsSnapshot } from "../api/client";

type Props = {
  insights: InsightsSnapshot | null;
};

function iconForTopic(topic: string): LucideIcon {
  const t = topic.toLowerCase();
  if (/price|cost|premium|save|budget/.test(t)) return TrendingDown;
  if (/cover|policy|keep|retain/.test(t)) return Shield;
  if (/alternat|option|open|switch|compet/.test(t)) return Handshake;
  return Sparkles;
}

export function LiveInsightsStrip({ insights }: Props) {
  const topics = insights?.topics?.filter(Boolean) ?? [];
  if (topics.length === 0) return null;

  return (
    <div className="live-insights-strip no-drag" aria-label="Live insights">
      <span className="live-insights-label">
        <Sparkles aria-hidden size={12} />
        Live insights
      </span>
      <div className="live-insights-chips">
        {topics.map((topic) => {
          const Icon = iconForTopic(topic);
          return (
            <span key={topic} className="live-insight-chip">
              <Icon aria-hidden size={12} />
              {topic}
            </span>
          );
        })}
      </div>
    </div>
  );
}
