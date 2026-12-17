import type { CrmLookupSnapshot } from "../crm/crmLookupState";
import { draftName, requiredFields, type NewClientDraft } from "../crm/newContact";
import { displayPhone } from "./CallHeader";

type Props = {
  lookup: CrmLookupSnapshot;
  /** Caller not in the CRM: the new-client draft for this call (I-21). */
  newClient?: NewClientDraft | null;
  /** Amor's browser (the Navigator) is open beside the call. */
  live: boolean;
  onShowBrowser: () => void;
};

type StripStep = { label: string; state: "did" | "doing" | "bad" | "todo" };
type Strip = { title: string; tone: "busy" | "ok" | "warn"; steps: StripStep[] };

function secs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function lookupStrip(l: CrmLookupSnapshot): Strip {
  const steps: StripStep[] = l.steps
    .filter((s) => s.state !== "skipped" || l.status === "running")
    .map((s) => ({
      label: s.label,
      state: s.state === "done" ? "did" : s.state === "active" ? "doing" : s.state === "failed" ? "bad" : "todo",
    }));
  switch (l.status) {
    case "running":
      return {
        title: l.heardName ? `Heard “${l.heardName}”: searching your CRM` : "Navigator is finding this customer in your CRM",
        tone: "busy",
        steps,
      };
    case "found":
      return { title: `Found in ${secs(l.elapsedMs)}`, tone: "ok", steps };
    case "ambiguous":
      return {
        title: l.heardName ? `More than one possible ${l.heardName}` : "Several customers share this number",
        tone: "ok",
        steps,
      };
    case "not_found":
      return {
        title: l.heardName
          ? `No ${l.heardName} in your CRM (searched in ${secs(l.elapsedMs)})`
          : `No contact with this number (searched in ${secs(l.elapsedMs)})`,
        tone: "warn",
        steps,
      };
    case "signed_out":
      return { title: "Your CRM is signed out", tone: "warn", steps };
    case "no_search":
      return { title: "Amor couldn't search this CRM", tone: "warn", steps };
    case "error":
    default:
      return { title: "CRM lookup didn't finish", tone: "warn", steps };
  }
}

/** Title and steps while the caller becomes a new client in the CRM. */
function newClientStrip(l: CrmLookupSnapshot, d: NewClientDraft): Strip {
  const name = draftName(d) ?? l.heardName ?? "the caller";
  const searched: StripStep[] = [
    { label: `Search ${displayPhone(l.phone)}`, state: "bad" },
    { label: `Search “${l.heardName ?? name}”`, state: "bad" },
  ];
  const fill = (a: StripStep["state"], b: StripStep["state"], c: StripStep["state"]): StripStep[] => [
    { label: "Fill your CRM's New contact form", state: a },
    { label: "Press Create contact", state: b },
    { label: "Open the new record", state: c },
  ];
  switch (d.status) {
    case "reading_form":
      return {
        title: "Not found by phone or by name: probably a new client",
        tone: "busy",
        steps: [...searched, { label: "Read the CRM's New contact form", state: "doing" }],
      };
    case "collecting":
      return {
        title: `New client: your CRM's form needs ${requiredFields(d).length} fields`,
        tone: "ok",
        steps: [...searched, { label: "Read the CRM's New contact form", state: "did" }],
      };
    case "saving":
      return { title: "Creating the contact in your CRM", tone: "busy", steps: fill("doing", "todo", "todo") };
    case "saved":
      return { title: `Created ${d.recordName ?? name} in your CRM`, tone: "ok", steps: fill("did", "did", "did") };
    case "signed_out":
      return {
        title: "Your CRM is signed out",
        tone: "warn",
        steps: [...searched, { label: "Read the CRM's New contact form", state: "bad" }],
      };
    case "no_form":
    case "failed":
    default:
      return {
        title: "Couldn't open your CRM's New contact form",
        tone: "warn",
        steps: [...searched, { label: "Read the CRM's New contact form", state: "bad" }],
      };
  }
}

/**
 * Goal 1: the Navigator strip under the call card. Says what Amor is doing in
 * the broker's CRM, step by step, as in the prototype.
 */
export function CrmLookupPanel({ lookup, newClient = null, live, onShowBrowser }: Props) {
  const strip = newClient ? newClientStrip(lookup, newClient) : lookupStrip(lookup);
  return (
    <section
      className={`nav-strip no-drag is-${strip.tone}`}
      aria-label="Navigator in your CRM"
      aria-live="polite"
      title={lookup.via ? `${lookup.crmHost} · ${lookup.via}` : lookup.crmHost}
    >
      <span className={`nav-blob${strip.tone === "busy" ? " is-busy" : ""}`} aria-hidden />
      <div className="nav-strip-body">
        <b className="nav-strip-title">{strip.title}</b>
        {strip.steps.length > 0 ? (
          <ol className="nav-strip-steps">
            {strip.steps.map((s) => (
              <li key={s.label} className={`is-${s.state}`}>
                {s.label}
              </li>
            ))}
          </ol>
        ) : null}
        {!live ? (
          <button type="button" className="link-btn nav-strip-show" onClick={onShowBrowser}>
            Watch in Amor's browser
          </button>
        ) : null}
      </div>
    </section>
  );
}
