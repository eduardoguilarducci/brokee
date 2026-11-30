import { Calendar, Sparkles } from "lucide-react";
import type { CustomerProfile, Quote } from "../api/client";
import { Badge } from "./ui";

type Props = {
  profile: CustomerProfile | null;
  remoteNumber: string;
  quotes: Quote[];
  gathering?: boolean;
  onOpenCRM?: () => void;
};

function initials(name?: string | null): string {
  if (!name?.trim()) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function fmtShortDate(iso?: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function money(amount: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(0)}`;
  }
}

function annualFromQuote(q: Quote): number {
  return q.premiumMonthly * 12;
}

export function CallContactCard({
  profile,
  remoteNumber,
  quotes,
  gathering = false,
  onOpenCRM,
}: Props) {
  const load = profile?.loadState || "loading";
  const name = profile?.fullName || null;
  const phone = profile?.phoneNumber || remoteNumber || "—";
  const currency = profile?.currency || "USD";
  const policy = profile?.currentPolicies?.[0];
  const policyLabel = policy
    ? [policy.type, policy.status].filter(Boolean).join(" · ")
    : gathering || load === "loading"
      ? "Retrieving from CRM…"
      : profile?.relationshipStatus === "existing_customer"
        ? "Existing customer"
        : "Active call";

  const currentPremium = profile?.currentAnnualPremium ?? null;
  const quotePool = profile?.openQuotes?.length ? profile.openQuotes : quotes;
  const bestQuote =
    quotePool.length > 0
      ? quotePool.reduce((best, q) => (annualFromQuote(q) < annualFromQuote(best) ? q : best))
      : null;
  const newPremium = bestQuote ? annualFromQuote(bestQuote) : null;

  let deltaPct: number | null = null;
  if (currentPremium != null && newPremium != null && currentPremium > 0) {
    deltaPct = Math.round(((newPremium - currentPremium) / currentPremium) * 100);
  }

  const savings =
    currentPremium != null && newPremium != null && newPremium < currentPremium
      ? currentPremium - newPremium
      : null;

  const opportunity =
    savings != null
      ? `Save up to ${money(savings, currency)}/yr`
      : profile?.crossSellOpportunities?.[0] || null;

  const renewalDue = fmtShortDate(profile?.nextRenewalAt);
  const isRenewal =
    /renew/i.test(policy?.status || "") ||
    /renew/i.test(profile?.pendingActions?.join(" ") || "") ||
    Boolean(profile?.nextRenewalAt);

  const showMetrics =
    currentPremium != null || newPremium != null || opportunity || gathering;

  return (
    <section
      className={`call-contact-card no-drag${gathering ? " is-gathering" : ""}`}
      aria-label="Customer on this call"
    >
      <div className="call-contact-top">
        <div className={`call-contact-avatar${name ? "" : " is-skeleton"}`} aria-hidden>
          {name ? initials(name) : "··"}
        </div>
        <div className="call-contact-identity">
          <div className="call-contact-name-row">
            <strong className="call-contact-name">
              {name || (gathering || load === "loading" ? "Gathering profile…" : "Unknown contact")}
            </strong>
            <div className="call-contact-badges">
              {isRenewal ? <span className="pill call-renewal-pill">Renewal</span> : null}
              {renewalDue ? (
                <span className="call-contact-due">
                  <Calendar aria-hidden size={12} />
                  Due: {renewalDue}
                </span>
              ) : null}
            </div>
          </div>
          <div className="sub call-contact-meta">{policyLabel}</div>
          <div className="call-contact-phone">{phone}</div>
        </div>
      </div>

      {showMetrics ? (
        <div className="call-contact-metrics">
          {currentPremium != null ? (
            <div className="call-metric call-metric-enter">
              <span className="call-metric-label">Current Premium</span>
              <span className="call-metric-value">{money(currentPremium, currency)}/yr</span>
            </div>
          ) : gathering ? (
            <div className="call-metric is-skeleton" aria-hidden>
              <span className="ph" />
              <span className="ph short" />
            </div>
          ) : null}
          {newPremium != null ? (
            <div className="call-metric call-metric-enter">
              <span className="call-metric-label">New Premium</span>
              <span className="call-metric-value-row">
                <span className="call-metric-value">{money(newPremium, currency)}/yr</span>
                {deltaPct != null && deltaPct !== 0 ? (
                  <Badge tone={deltaPct > 0 ? "danger" : "success"}>
                    {deltaPct > 0 ? "+" : ""}
                    {deltaPct}%
                  </Badge>
                ) : null}
              </span>
            </div>
          ) : gathering ? (
            <div className="call-metric is-skeleton" aria-hidden>
              <span className="ph" />
              <span className="ph short" />
            </div>
          ) : null}
          {opportunity ? (
            <div className="call-opportunity call-metric-enter" role="status">
              <Sparkles aria-hidden size={14} />
              <span>{opportunity}</span>
            </div>
          ) : gathering && currentPremium != null ? (
            <div className="call-opportunity is-skeleton" aria-hidden>
              <span className="ph" />
            </div>
          ) : null}
        </div>
      ) : null}

      {onOpenCRM && profile?.recordUrl ? (
        <button type="button" className="btn call-contact-crm" onClick={onOpenCRM}>
          Open CRM record
        </button>
      ) : null}
    </section>
  );
}
