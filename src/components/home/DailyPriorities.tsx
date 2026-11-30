import { FileText, RefreshCw, Users } from "lucide-react";
import type { ReactNode } from "react";

export type PriorityItem = {
  id: string;
  title: string;
  count: number;
  description: string;
  icon: "renewals" | "proposals" | "leads";
};

type Props = {
  items: PriorityItem[] | null;
  configured: boolean;
};

function iconFor(kind: PriorityItem["icon"]): ReactNode {
  switch (kind) {
    case "renewals":
      return <RefreshCw aria-hidden size={14} />;
    case "proposals":
      return <FileText aria-hidden size={14} />;
    case "leads":
      return <Users aria-hidden size={14} />;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export const DEV_DEMO_PRIORITIES: PriorityItem[] = [
  {
    id: "renewals",
    title: "Renewals",
    count: 3,
    description: "Due this week",
    icon: "renewals",
  },
  {
    id: "proposals",
    title: "Pending proposals",
    count: 5,
    description: "Awaiting follow-up",
    icon: "proposals",
  },
  {
    id: "leads",
    title: "New leads",
    count: 2,
    description: "Unreviewed today",
    icon: "leads",
  },
];

export function DailyPriorities({ items, configured }: Props) {
  if (!configured || !items || items.length === 0) {
    return (
      <section className="home-priorities" aria-label="Daily priorities">
        <h2 className="home-section-title">Today’s focus</h2>
        <p className="sub home-priorities-empty">
          Priorities are not configured yet. Connect a data source to see renewals,
          proposals, and leads here.
        </p>
      </section>
    );
  }

  return (
    <section className="home-priorities" aria-label="Daily priorities">
      <h2 className="home-section-title">Today’s focus</h2>
      <ul className="priority-list">
        {items.map((item) => (
          <li key={item.id} className="priority-card">
            <span className="priority-icon" aria-hidden>
              {iconFor(item.icon)}
            </span>
            <div className="priority-copy">
              <div className="priority-title-row">
                <strong>{item.title}</strong>
                <span className="priority-count">{item.count}</span>
              </div>
              <span className="sub">{item.description}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
