import type { ReactNode } from "react";
import { DailyPriorities, DEV_DEMO_PRIORITIES, type PriorityItem } from "./DailyPriorities";
import { QuickActions, type QuickAction, type QuickActionId } from "./QuickActions";

type Props = {
  greeting: string;
  focusLine: string;
  priorities: PriorityItem[] | null;
  prioritiesConfigured: boolean;
  quickActions: QuickAction[];
  onQuickAction: (id: QuickActionId) => void;
  busy?: boolean;
  commandSlot: ReactNode;
  chatSlot?: ReactNode;
  error?: string | null;
};

export function HomeWorkspace({
  greeting,
  focusLine,
  priorities,
  prioritiesConfigured,
  quickActions,
  onQuickAction,
  busy = false,
  commandSlot,
  chatSlot,
  error,
}: Props) {
  return (
    <div className="home-workspace no-drag">
      <header className="home-greeting">
        <h1 className="home-greeting-title">{greeting}</h1>
        <p className="sub">{focusLine}</p>
      </header>

      <DailyPriorities items={priorities} configured={prioritiesConfigured} />

      <section className="home-primary-action" aria-label="Morning workflow">
        <button
          type="button"
          className="btn primary home-morning-btn"
          disabled
          title="Morning workflow is not connected yet"
          aria-disabled
        >
          Handle my morning
        </button>
        <p className="sub home-morning-hint">Ready for future workflow integration.</p>
      </section>

      <QuickActions actions={quickActions} onAction={onQuickAction} busy={busy} />

      {chatSlot ? <div className="home-chat-slot">{chatSlot}</div> : null}

      <div className="home-command-slot">{commandSlot}</div>
      {error ? <div className="err">{error}</div> : null}
    </div>
  );
}

export function timeOfDayGreeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning!";
  if (h < 18) return "Good afternoon!";
  return "Good evening!";
}

export function resolveHomePriorities(): {
  items: PriorityItem[] | null;
  configured: boolean;
} {
  if (import.meta.env.DEV) {
    return { items: DEV_DEMO_PRIORITIES, configured: true };
  }
  return { items: null, configured: false };
}
