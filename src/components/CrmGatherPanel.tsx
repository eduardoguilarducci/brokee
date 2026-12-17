import {
  Check,
  ClipboardPen,
  FileSearch,
  LoaderCircle,
  Phone,
  Send,
  Sparkles,
  UserRound,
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
    case "open_form":
      return FileSearch;
    case "fill_name":
      return UserRound;
    case "fill_fields":
      return ClipboardPen;
    case "fill_phone":
      return Phone;
    case "submit_form":
      return Send;
    case "read_quote":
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
  return label
    .replace(/^Entering\s+/i, "")
    .replace(/^Opening\s+/i, "")
    .replace(/^Reading\s+/i, "")
    .replace(/^Submitting\s+/i, "");
}

export function CrmGatherPanel({ gather }: Props) {
  if (!gather.active || !gather.stage) return null;

  const working = gather.stage.id !== "done";
  const host = (() => {
    try {
      return new URL(gather.url).hostname.replace(/^www\./, "");
    } catch {
      return gather.url;
    }
  })();

  return (
    <section className="crm-progress no-drag" aria-label="Broker form gather progress" aria-live="polite">
      <div className="crm-progress-head">
        <span className="crm-progress-status" aria-hidden>
          {working ? (
            <LoaderCircle size={12} className="crm-tool-spin" />
          ) : (
            <Check size={12} />
          )}
        </span>
        <span className="crm-progress-headline">
          {working ? gather.stage.label : "Broker quote ready"}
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

      <div className="crm-progress-url meta" title={gather.url}>
        {host}
        {gather.brokerQuoteNumber ? (
          <span className="crm-progress-quote">
            {" "}
            · New Quote received. Quote number: {gather.brokerQuoteNumber}
          </span>
        ) : null}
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
