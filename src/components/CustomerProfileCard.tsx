import type { CustomerProfile, InsurancePolicy } from "../api/client";

type Props = {
  profile: CustomerProfile | null;
  expanded: boolean;
  onToggle: () => void;
  sideLayout?: boolean;
  onOpenCRM?: () => void;
};

function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString();
  } catch {
    return "—";
  }
}

function relationshipLabel(s?: string): string {
  switch (s) {
    case "prospect":
      return "Prospect";
    case "existing_customer":
      return "Existing customer";
    case "former_customer":
      return "Former customer";
    default:
      return "Unknown";
  }
}

function policyLine(p: InsurancePolicy): string {
  const parts = [p.type, p.carrier || "carrier —", p.status];
  if (p.policyId) parts.push(p.policyId);
  return parts.filter(Boolean).join(" · ");
}

export function CustomerProfileCard({
  profile,
  expanded,
  onToggle,
  sideLayout,
  onOpenCRM,
}: Props) {
  const load = profile?.loadState || "loading";
  const name = profile?.fullName;
  const phone = profile?.phoneNumber || "—";

  return (
    <section
      className={`customer-profile ${sideLayout ? "profile-side" : "profile-stack"} ${expanded ? "expanded" : "collapsed"}`}
      aria-label="Customer insurance profile"
    >
      <button
        type="button"
        className="profile-toggle"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <span className="profile-chevron" aria-hidden>
          {expanded ? "▾" : "▸"}
        </span>
        <span className="profile-summary">
          {load === "loading" ? (
            "Loading profile…"
          ) : load === "unavailable" ? (
            <>Profile unavailable · {phone}</>
          ) : name ? (
            <>
              <strong>{name}</strong>
              <span className="meta"> · {relationshipLabel(profile?.relationshipStatus)}</span>
            </>
          ) : (
            <>
              Unknown contact · {phone}
              <span className="meta"> · {relationshipLabel(profile?.relationshipStatus)}</span>
            </>
          )}
        </span>
      </button>

      {expanded ? (
        <div className="profile-body">
          {load === "loading" ? (
            <div className="profile-placeholders">
              <div className="ph" />
              <div className="ph" />
              <div className="ph short" />
            </div>
          ) : (
            <dl className="kv profile-kv">
              <dt>Phone</dt>
              <dd>{phone}</dd>
              <dt>Name</dt>
              <dd>{name || "—"}</dd>
              <dt>Relationship</dt>
              <dd>{relationshipLabel(profile?.relationshipStatus)}</dd>
              <dt>Last contact</dt>
              <dd>
                {profile?.previousCallCount == null
                  ? "—"
                  : profile.previousCallCount === 0
                    ? "No prior calls"
                    : `${fmtDate(profile.lastContactAt)} (${profile.previousCallCount} prior)`}
              </dd>
              <dt>Policies</dt>
              <dd>
                {profile?.currentPolicies == null
                  ? "—"
                  : profile.currentPolicies.length === 0
                    ? "None on file"
                    : profile.currentPolicies.map((p, i) => (
                        <div key={i}>{policyLine(p)}</div>
                      ))}
              </dd>
              <dt>Renewal</dt>
              <dd>{fmtDate(profile?.nextRenewalAt)}</dd>
              <dt>Annual premium</dt>
              <dd>
                {profile?.currentAnnualPremium == null
                  ? "—"
                  : `${profile.currency || "USD"} ${profile.currentAnnualPremium.toFixed(0)}`}
              </dd>
              <dt>Open quotes</dt>
              <dd>
                {profile?.openQuotes == null
                  ? "—"
                  : profile.openQuotes.length === 0
                    ? "None"
                    : `${profile.openQuotes.length} quote(s)`}
              </dd>
              <dt>Pending</dt>
              <dd>
                {profile?.pendingActions == null
                  ? "—"
                  : profile.pendingActions.length === 0
                    ? "None"
                    : profile.pendingActions.join(" · ")}
              </dd>
              <dt>Last summary</dt>
              <dd>{profile?.lastConversationSummary || "—"}</dd>
              <dt>Cross-sell</dt>
              <dd>
                {profile?.crossSellOpportunities == null
                  ? "—"
                  : profile.crossSellOpportunities.length === 0
                    ? "None"
                    : profile.crossSellOpportunities.join(" · ")}
              </dd>
            </dl>
          )}
          {onOpenCRM && profile?.recordUrl ? (
            <button type="button" className="btn" onClick={onOpenCRM}>
              Open CRM record
            </button>
          ) : null}
          <p className="hint profile-hint">
            Unavailable fields show as — · never invented. Messaging to customer is not configured.
          </p>
        </div>
      ) : (
        <div className="profile-compact-meta meta">
          {load === "known" || load === "partial"
            ? [
                relationshipLabel(profile?.relationshipStatus),
                profile?.currentPolicies?.[0]
                  ? policyLine(profile.currentPolicies[0])
                  : "Policies —",
                profile?.lastContactAt
                  ? `Last ${fmtDate(profile.lastContactAt)}`
                  : "Last contact —",
              ].join(" · ")
            : "Insurance info unavailable"}
        </div>
      )}
    </section>
  );
}
