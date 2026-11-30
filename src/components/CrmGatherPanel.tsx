import {
  Check,
  FileSearch,
  LoaderCircle,
  Search,
  Shield,
  Sparkles,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { CrmGatherSnapshot, CrmGatherStageId } from "../state/crmScrapeSimulation";

type Props = {
  gather: CrmGatherSnapshot;
};

function stageState(
  id: CrmGatherStageId,
  gather: CrmGatherSnapshot,
): "done" | "active" | "pending" {
  if (gather.completedIds.includes(id)) return "done";
  if (gather.stage?.id === id) return "active";
  return "pending";
}

function iconFor(id: CrmGatherStageId): LucideIcon {
  switch (id) {
    case "open_crm":
      return Search;
    case "search_phone":
      return FileSearch;
    case "customer_profile":
      return UserRound;
    case "policies":
      return Shield;
    case "premiums":
      return Wallet;
    case "quotes":
      return FileSearch;
    case "insights":
      return Sparkles;
    case "done":
      return Check;
    default: {
      const _exhaustive: never = id;
      return _exhaustive;
    }
  }
}

function shortLabel(label: string): string {
  return label.replace(/^Gathering\s+/i, "").replace(/^Loading\s+/i, "");
}

export function CrmGatherPanel({ gather }: Props) {
  if (!gather.active || !gather.stage) return null;

  const working = gather.stage.id !== "done";

  return (
    <section className="crm-progress no-drag" aria-label="CRM gather progress" aria-live="polite">
      <div className="crm-progress-head">
        <span className="crm-progress-status" aria-hidden>
          {working ? (
            <LoaderCircle size={12} className="crm-tool-spin" />
          ) : (
            <Check size={12} />
          )}
        </span>
        <span className="crm-progress-headline">
          {working ? gather.stage.label : "CRM brief ready"}
        </span>
        <span className="crm-progress-pct meta">{gather.percent}%</span>
      </div>

      <div
        className="crm-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={gather.percent}
        aria-label={gather.stage.label}
      >
        <i style={{ width: `${gather.percent}%` }} />
      </div>

      <ol className="crm-progress-steps">
        {gather.stages.map((stage) => {
          const state = stageState(stage.id, gather);
          const Icon = iconFor(stage.id);
          return (
            <li key={stage.id} className={`crm-progress-step is-${state}`}>
              <span className="crm-progress-step-icon" aria-hidden>
                <Icon size={11} />
              </span>
              <span className="crm-progress-step-label">{shortLabel(stage.label)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
