import {
  Check,
  ExternalLink,
  FileSearch,
  LoaderCircle,
  LogIn,
  Eye,
  EyeOff,
  Search,
  UserRound,
  UserSearch,
  X,
  type LucideIcon,
} from "lucide-react";
import type { CrmLookupSnapshot } from "../crm/crmLookupState";
import type { LookupStepId } from "../crm/lookupRunner";

type Props = {
  lookup: CrmLookupSnapshot;
  onOpenCrm: () => void;
  onPickCandidate: (name: string) => void;
  /** The Navigator (with the CRM tab) is open beside the call. */
  live: boolean;
  onToggleLive: (on: boolean) => void;
};

const STEP_ICON: Record<LookupStepId, LucideIcon> = {
  open_crm: FileSearch,
  search: Search,
  match: UserSearch,
  open_record: ExternalLink,
  read_record: UserRound,
};

function headline(l: CrmLookupSnapshot): string {
  switch (l.status) {
    case "running":
      return l.heardName ? `Finding ${l.heardName} in your CRM…` : "Finding this caller in your CRM…";
    case "found":
      return `Found ${l.name ?? "the customer"} in your CRM`;
    case "ambiguous":
      return "Several customers share this number";
    case "not_found":
      return l.heardName ? `No ${l.heardName} with this number in your CRM` : "Not in your CRM yet";
    case "signed_out":
      return "Your CRM signed you out";
    case "no_search":
      return "Amor couldn't search this CRM";
    case "error":
    default:
      return "CRM lookup didn't finish";
  }
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * Goal 1: Navigator finding the caller in the broker's web CRM while the call
 * connects. Read only; the broker can open the CRM view at any time.
 */
export function CrmLookupPanel({ lookup, onOpenCrm, onPickCandidate, live, onToggleLive }: Props) {
  const running = lookup.status === "running";
  const ok = lookup.status === "found";
  const steps = lookup.steps.filter((s) => s.state !== "skipped" || running);

  return (
    <section className="crm-progress crm-lookup no-drag" aria-label="CRM lookup" aria-live="polite">
      <div className="crm-progress-head">
        <span className={`crm-progress-status${ok ? " is-ok" : running ? "" : " is-warn"}`} aria-hidden>
          {running ? <LoaderCircle size={12} className="crm-tool-spin" /> : ok ? <Check size={12} /> : <X size={12} />}
        </span>
        <span className="crm-progress-headline">{headline(lookup)}</span>
        {lookup.elapsedMs > 0 ? <span className="crm-progress-pct meta">{seconds(lookup.elapsedMs)}</span> : null}
      </div>

      <div className="crm-progress-url meta" title={lookup.crmHost}>
        {lookup.crmHost}
        {ok && lookup.basis ? (
          <span className="crm-progress-quote">
            {" "}
            · matched by {lookup.basis === "phone+name" ? "phone and name" : lookup.basis}
          </span>
        ) : null}
        {lookup.via ? <span className="crm-progress-quote"> · {lookup.via}</span> : null}
      </div>

      {steps.length > 0 ? (
        <ol className="crm-progress-steps">
          {steps.map((step) => {
            const Icon = STEP_ICON[step.id];
            const state =
              step.state === "done" ? "done" : step.state === "active" ? "active" : step.state === "failed" ? "failed" : "pending";
            return (
              <li key={step.id} className={`crm-progress-step is-${state}`} title={step.ms != null ? `${step.ms} ms` : undefined}>
                <span className="crm-progress-step-icon" aria-hidden>
                  <Icon size={11} />
                </span>
                <span className="crm-progress-step-label">{step.label}</span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {lookup.message && !ok ? <p className="crm-lookup-message">{lookup.message}</p> : null}

      {lookup.status === "ambiguous" && lookup.candidates.length > 0 ? (
        <div className="crm-lookup-candidates" role="group" aria-label="Who is on the call?">
          {lookup.candidates.map((c) => (
            <button key={`${c.title}|${c.detail}`} type="button" className="btn" onClick={() => onPickCandidate(c.title)}>
              <UserRound size={12} aria-hidden />
              {c.title}
            </button>
          ))}
        </div>
      ) : null}

      {!running || live ? (
        <div className="crm-lookup-actions">
          <button type="button" className="btn" onClick={() => onToggleLive(!live)} aria-pressed={live}>
            {live ? <EyeOff size={12} aria-hidden /> : <Eye size={12} aria-hidden />}
            {live ? "Hide Navigator" : "Watch in Navigator"}
          </button>
          {!running ? (
          <button type="button" className="btn" onClick={onOpenCrm}>
            {lookup.status === "signed_out" ? <LogIn size={12} aria-hidden /> : <ExternalLink size={12} aria-hidden />}
            {lookup.status === "signed_out" ? "Sign in to your CRM" : ok ? "Open record" : "Open CRM"}
          </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
