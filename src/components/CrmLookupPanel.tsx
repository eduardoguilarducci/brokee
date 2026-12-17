import {
  Check,
  ClipboardList,
  PenLine,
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
import { draftName, requiredFields, type NewClientDraft } from "../crm/newContact";
import { formatUsPhone } from "../crm/phone";

type Props = {
  lookup: CrmLookupSnapshot;
  /** Caller not in the CRM: the new-client draft for this call (I-21). */
  newClient?: NewClientDraft | null;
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
      return l.heardName ? `More than one possible ${l.heardName}. Pick the right one` : "Several customers share this number";
    case "not_found":
      return l.heardName ? `No ${l.heardName} in your CRM` : "Not found by phone. Ask for their name or email";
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
type PlanStep = { label: string; state: "done" | "active" | "failed" | "pending"; icon: LucideIcon };

/** Headline and steps while the caller becomes a new client in the CRM. */
function newClientView(l: CrmLookupSnapshot, d: NewClientDraft): { headline: string; tone: "run" | "ok" | "warn"; steps: PlanStep[] } {
  const name = draftName(d) ?? l.heardName ?? "the caller";
  const found: PlanStep[] = [
    { label: `Search ${formatUsPhone(l.phone)}`, state: "failed", icon: Search },
    { label: `Search “${l.heardName ?? name}”`, state: "failed", icon: UserSearch },
  ];
  switch (d.status) {
    case "reading_form":
      return { headline: "Not found by phone or by name: probably a new client", tone: "run", steps: [...found, { label: "Read the CRM's New contact form", state: "active", icon: ClipboardList }] };
    case "collecting":
      return {
        headline: `New client: your CRM's form needs ${requiredFields(d).length} fields`,
        tone: "ok",
        steps: [...found, { label: "Read the CRM's New contact form", state: "done", icon: ClipboardList }],
      };
    case "saving":
      return {
        headline: "Creating the contact in your CRM",
        tone: "run",
        steps: [
          { label: "Fill the New contact form", state: "active", icon: PenLine },
          { label: "Press Create contact", state: "pending", icon: Check },
          { label: "Open the new record", state: "pending", icon: ExternalLink },
        ],
      };
    case "saved":
      return {
        headline: `Created ${d.recordName ?? name} in your CRM`,
        tone: "ok",
        steps: [
          { label: "Fill the New contact form", state: "done", icon: PenLine },
          { label: "Press Create contact", state: "done", icon: Check },
          { label: "Open the new record", state: "done", icon: ExternalLink },
        ],
      };
    case "signed_out":
      return { headline: "Your CRM signed you out", tone: "warn", steps: [...found, { label: "Read the CRM's New contact form", state: "failed", icon: ClipboardList }] };
    case "no_form":
    case "failed":
    default:
      return { headline: "Couldn't open your CRM's New contact form", tone: "warn", steps: [...found, { label: "Read the CRM's New contact form", state: "failed", icon: ClipboardList }] };
  }
}

export function CrmLookupPanel({ lookup, newClient = null, onOpenCrm, onPickCandidate, live, onToggleLive }: Props) {
  if (newClient) {
    const v = newClientView(lookup, newClient);
    return (
      <section className="crm-progress crm-lookup no-drag" aria-label="CRM lookup" aria-live="polite">
        <div className="crm-progress-head">
          <span className={`crm-progress-status${v.tone === "ok" ? " is-ok" : v.tone === "warn" ? " is-warn" : ""}`} aria-hidden>
            {v.tone === "run" ? <LoaderCircle size={12} className="crm-tool-spin" /> : v.tone === "ok" ? <Check size={12} /> : <X size={12} />}
          </span>
          <span className="crm-progress-headline">{v.headline}</span>
        </div>
        <div className="crm-progress-url meta" title={lookup.crmHost}>
          {lookup.crmHost}
        </div>
        <ol className="crm-progress-steps">
          {v.steps.map((step) => (
            <li key={step.label} className={`crm-progress-step is-${step.state}`}>
              <span className="crm-progress-step-icon" aria-hidden>
                <step.icon size={11} />
              </span>
              <span className="crm-progress-step-label">{step.label}</span>
            </li>
          ))}
        </ol>
        {newClient.message && (newClient.status === "no_form" || newClient.status === "signed_out" || newClient.status === "failed") ? (
          <p className="crm-lookup-message">{newClient.message}</p>
        ) : null}
        {newClient.status !== "reading_form" && newClient.status !== "saving" ? (
          <div className="crm-lookup-actions">
            <button type="button" className="btn" onClick={() => onToggleLive(!live)} aria-pressed={live}>
              {live ? <EyeOff size={12} aria-hidden /> : <Eye size={12} aria-hidden />}
              {live ? "Hide CRM" : "Show CRM here"}
            </button>
            <button type="button" className="btn" onClick={onOpenCrm}>
              {newClient.status === "signed_out" ? <LogIn size={12} aria-hidden /> : <ExternalLink size={12} aria-hidden />}
              {newClient.status === "signed_out" ? "Sign in to your CRM" : newClient.status === "saved" ? "Open record" : "Open CRM"}
            </button>
          </div>
        ) : null}
      </section>
    );
  }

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
