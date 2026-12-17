import { ArrowUpRight, Pin } from "lucide-react";
import type { CustomerProfile } from "../api/client";
import type { CrmLookupSnapshot } from "../crm/crmLookupState";
import { displayPhone } from "./CallHeader";

type Props = {
  profile: CustomerProfile | null;
  remoteNumber: string;
  /** The CRM lookup for this call, when one ran. */
  lookup?: CrmLookupSnapshot | null;
  gathering?: boolean;
  brokerQuoteNumber?: string | null;
  onOpenRecord: () => void;
  onPickCandidate: (name: string) => void;
};

function Skeleton() {
  return (
    <section className="cust-card no-drag" aria-label="Customer" aria-busy="true">
      <div className="cust-row">
        <b className="cust-label">Customer</b>
        <span className="cust-aside">looking up…</span>
      </div>
      <div className="cust-skel is-short" />
      <div className="cust-skel is-long" />
      <div className="cust-skel is-tiny" />
    </section>
  );
}

function Message({ title, phone, note, action, onAction }: { title: string; phone?: string; note?: string | null; action?: string; onAction?: () => void }) {
  return (
    <section className="cust-card no-drag fade-in" aria-label="Customer">
      <b className="cust-message-title">{title}</b>
      {phone ? <div className="cust-muted">{phone}</div> : null}
      {note ? <div className="cust-note">{note}</div> : null}
      {action && onAction ? (
        <button type="button" className="link-btn cust-link" onClick={onAction}>
          {action}
        </button>
      ) : null}
    </section>
  );
}

/**
 * The customer on this call, as in the Goal 1 prototype: a skeleton while the
 * Navigator looks them up, then their CRM record (name, one line about them, a
 * few record lines, the latest note) with a link to the record. Everything shown
 * comes from the CRM; nothing is invented.
 */
export function CallContactCard({
  profile,
  remoteNumber,
  lookup = null,
  gathering = false,
  brokerQuoteNumber = null,
  onOpenRecord,
  onPickCandidate,
}: Props) {
  const name = profile?.fullName || null;
  const phone = displayPhone(profile?.phoneNumber || remoteNumber || "");
  const quoteNumber = brokerQuoteNumber || profile?.brokerQuoteNumber || null;

  if (!name) {
    if (lookup?.status === "ambiguous") {
      return (
        <section className="cust-card no-drag fade-in" aria-label="Customer">
          <b className="cust-message-title">Which customer is this?</b>
          <div className="cust-note">
            {lookup.candidates.length > 1 ? `${lookup.candidates.length} contacts` : "More than one contact"} in your CRM match{" "}
            {lookup.heardName ? `“${lookup.heardName}”` : displayPhone(lookup.phone)}. Pick one, or I'll choose when I hear a
            name.
          </div>
          <div className="cust-choose" role="group" aria-label="Who is on the call?">
            {lookup.candidates.map((c) => (
              <button key={`${c.title}|${c.detail}`} type="button" onClick={() => onPickCandidate(c.title)}>
                {c.title}
                {c.detail ? <span className="cust-muted"> · {c.detail}</span> : null}
              </button>
            ))}
          </div>
        </section>
      );
    }
    if (lookup?.status === "not_found") {
      return (
        <Message
          title={lookup.heardName ? `No ${lookup.heardName} in your CRM` : "Not found by phone"}
          phone={phone}
          note={
            lookup.heardName
              ? lookup.message
              : "That doesn't prove they're new: they may be on another phone. Ask for their name or email and I'll search again before starting a new client."
          }
        />
      );
    }
    if (lookup?.status === "signed_out") {
      return (
        <Message
          title="Couldn't look this caller up"
          note="Your CRM asked for a sign-in. Sign in inside Amor's browser (Amor never sees your password) and calls will find customers again. The call keeps going meanwhile."
          action="Sign in to your CRM"
          onAction={onOpenRecord}
        />
      );
    }
    if (lookup && (lookup.status === "no_search" || lookup.status === "error")) {
      return <Message title="Couldn't look this caller up" phone={phone} note={lookup.message} action="Open your CRM" onAction={onOpenRecord} />;
    }
    if (!lookup && profile?.loadState === "unknown") {
      return <Message title="Not in your CRM yet" phone={phone} />;
    }
    if (!lookup && profile?.loadState === "unavailable" && !gathering) {
      return <Message title="No CRM lookup for this call" phone={phone} note="Set your CRM's address in Settings and Amor finds callers there." />;
    }
    return <Skeleton />;
  }

  const fromCrm = Boolean(profile?.recordUrl) && profile?.loadState === "known";
  const elapsed = lookup?.status === "found" && lookup.elapsedMs > 0 ? `${(lookup.elapsedMs / 1000).toFixed(1)}s` : null;
  const summary =
    profile?.crmSummary ||
    [profile?.currentPolicies?.map((p) => p.type).join(", "), profile?.relationshipStatus !== "existing_customer" ? profile?.relationshipStatus : null]
      .filter(Boolean)
      .join(" · ");
  const rows: Array<{ left: string; right: string }> = profile?.crmFields?.length
    ? profile.crmFields.map((f) => ({ left: f.label, right: f.value }))
    : (profile?.currentPolicies ?? []).map((p) => ({
        left: [p.type, p.carrier].filter(Boolean).join(" · "),
        right: p.expirationDate ? `Renews ${new Date(p.expirationDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : p.status,
      }));
  const note = profile?.crmNote ?? (fromCrm ? null : profile?.notes) ?? null;

  return (
    <section className="cust-card no-drag fade-in" aria-label="Customer on this call">
      <div className="cust-row">
        <b className="cust-name">{name}</b>
        {fromCrm ? <span className="cust-src">From your CRM</span> : null}
        {elapsed ? <span className="cust-aside">{elapsed}</span> : null}
      </div>
      {summary ? <div className="cust-muted">{summary}</div> : <div className="cust-muted">{phone}</div>}
      {rows.length > 0 ? (
        <div className="cust-rows">
          {rows.map((r) => (
            <div key={`${r.left}|${r.right}`} className="cust-line">
              <span>{r.left}</span>
              <span>{r.right}</span>
            </div>
          ))}
        </div>
      ) : null}
      {note ? (
        <div className="cust-note cust-pin">
          <Pin size={12} aria-hidden />
          <span>{note}</span>
        </div>
      ) : null}
      {quoteNumber ? <div className="cust-note">New quote received: {quoteNumber}</div> : null}
      {profile?.recordUrl ? (
        <button type="button" className="link-btn cust-link" onClick={onOpenRecord}>
          Open record in browser
          <ArrowUpRight size={12} aria-hidden />
        </button>
      ) : null}
    </section>
  );
}
