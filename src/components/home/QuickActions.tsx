import { Globe, Search } from "lucide-react";
import type { ReactNode } from "react";

export type QuickActionId = "open_web" | "search";

export type QuickAction = {
  id: QuickActionId;
  label: string;
  description: string;
  enabled: boolean;
};

type Props = {
  actions: QuickAction[];
  onAction: (id: QuickActionId) => void;
  busy?: boolean;
};

function iconFor(id: QuickActionId): ReactNode {
  switch (id) {
    case "open_web":
      return <Globe aria-hidden size={16} />;
    case "search":
      return <Search aria-hidden size={16} />;
    default: {
      const _exhaustive: never = id;
      return _exhaustive;
    }
  }
}

export function QuickActions({ actions, onAction, busy = false }: Props) {
  return (
    <section className="home-quick-actions" aria-label="Quick actions">
      <h2 className="home-section-title">Quick actions</h2>
      <div className="quick-action-grid">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className="quick-action-item"
            disabled={busy || !action.enabled}
            title={action.description}
            onClick={() => onAction(action.id)}
          >
            <span className="quick-action-icon">{iconFor(action.id)}</span>
            <span className="quick-action-label">{action.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
