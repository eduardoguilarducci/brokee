import { Globe, LoaderCircle, Search } from "lucide-react";
import { getCompanionActions } from "../domain/companionActions";
import { useDomain } from "../domain/domainStore";

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Tabs of Amor's Navigator: the broker's CRM (where caller lookups run) and the
 * agent browser. They share one browser slot; the selected tab is the one shown.
 */
export function NavigatorTabs() {
  const tab = useDomain((s) => s.navigatorTab);
  const lookup = useDomain((s) => s.crmLookup);
  const browserTabs = useDomain((s) => s.browserTabs);
  const crmAvailable = typeof window !== "undefined" && typeof window.voiceeAgent?.crmReveal === "function";
  const searching = lookup?.status === "running";
  const agentLabel = browserTabs[0] ? browserTabs[0].title || hostOf(browserTabs[0].url) : "Browser";
  const agentLoading = browserTabs.some((t) => t.loading);
  const pick = (next: "crm" | "agent") => getCompanionActions().showNavigatorTab(next);

  return (
    <div className="tabs navigator-tabs no-drag" role="tablist" aria-label="Navigator tabs">
      {crmAvailable ? (
        <button
          type="button"
          role="tab"
          aria-selected={tab === "crm"}
          className={`tab${tab === "crm" ? " active" : ""}`}
          onClick={() => pick("crm")}
          title={lookup?.crmHost || "Your CRM"}
        >
          {searching ? <LoaderCircle size={12} className="crm-tool-spin" aria-hidden /> : <Search size={12} aria-hidden />}
          <span className="navigator-tab-label">{searching ? "Your CRM · searching" : "Your CRM"}</span>
        </button>
      ) : null}
      <button
        type="button"
        role="tab"
        aria-selected={tab === "agent" || !crmAvailable}
        className={`tab${tab === "agent" || !crmAvailable ? " active" : ""}`}
        onClick={() => pick("agent")}
        title={browserTabs[0]?.url || "Agent browser"}
      >
        {agentLoading ? <LoaderCircle size={12} className="crm-tool-spin" aria-hidden /> : <Globe size={12} aria-hidden />}
        <span className="navigator-tab-label">{agentLabel}</span>
        {browserTabs.length > 1 ? <span className="meta"> +{browserTabs.length - 1}</span> : null}
      </button>
    </div>
  );
}
