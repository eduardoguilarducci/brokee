import { X } from "lucide-react";
import { getCompanionActions } from "../domain/companionActions";
import { useDomain } from "../domain/domainStore";
import { BrowserHostSlot } from "./BrowserHostSlot";
import { NavigatorTabs } from "./NavigatorTabs";

/**
 * Amor's browser beside the call, as in the Goal 1 prototype: the broker watches
 * the Navigator work in the CRM while talking, and can take over at any time.
 */
export function NavigatorSidePanel() {
  const lookup = useDomain((s) => s.crmLookup);
  const status = useDomain((s) => s.browserAgentStatus);
  const tab = useDomain((s) => s.navigatorTab);
  const browserTabs = useDomain((s) => s.browserTabs);
  const running = lookup?.status === "running" || status === "running";
  const crmUrl = lookup ? lookup.recordUrl || `https://${lookup.crmHost}` : null;
  const url = tab === "crm" ? crmUrl : browserTabs[0]?.url || null;
  const part =
    tab !== "crm"
      ? "Agent browser"
      : lookup?.status === "signed_out"
        ? "CRM profile · signed out"
        : lookup?.status === "found"
          ? "CRM profile · signed in"
          : "CRM profile";
  return (
    <aside className="amor-browser no-drag" aria-label="Amor's browser">
      <div className="amor-browser-bar">
        <span className="amor-browser-tag">
          <span className={`nav-blob is-small${running ? " is-busy" : ""}`} aria-hidden />
          Amor's browser
        </span>
        <span className="amor-browser-url" title={url ?? undefined}>
          {url || "about:blank"}
        </span>
        <span className="amor-browser-part">{part}</span>
        <button
          type="button"
          className="icon-btn"
          aria-label="Hide Amor's browser"
          title="Hide Amor's browser"
          onClick={() => getCompanionActions().setNavigatorSide(false)}
        >
          <X size={14} aria-hidden />
        </button>
      </div>
      <NavigatorTabs />
      <div className="browser-host-frame">
        <BrowserHostSlot active label="Amor's browser" />
      </div>
      <div className="amor-browser-foot">Navigator works here while you talk. You can watch or take over at any time.</div>
    </aside>
  );
}
