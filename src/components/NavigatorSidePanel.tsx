import { X } from "lucide-react";
import { getCompanionActions } from "../domain/companionActions";
import { useDomain } from "../domain/domainStore";
import { AgentAvatar } from "./agents/AgentAvatar";
import { BrowserHostSlot } from "./BrowserHostSlot";
import { NavigatorTabs } from "./NavigatorTabs";

/** Amor's Navigator beside the call: the broker watches Amor work in the CRM while talking. */
export function NavigatorSidePanel() {
  const lookup = useDomain((s) => s.crmLookup);
  const status = useDomain((s) => s.browserAgentStatus);
  const running = lookup?.status === "running" || status === "running";
  return (
    <aside className="navigator-side no-drag" aria-label="Amor Navigator">
      <div className="agent-workspace-header navigator-side-header">
        <AgentAvatar size="toolbar-main" color="cyan" status={running ? "running" : status} mood={running ? "thinking" : "idle"} label="Amor Navigator" />
        <div className="titles">
          <strong>Amor Navigator</strong>
          <div className="sub">{lookup?.status === "running" ? `Searching ${lookup.crmHost}…` : lookup?.crmHost || "Browser session"}</div>
        </div>
        <button type="button" className="icon-btn" aria-label="Hide Navigator" title="Hide Navigator" onClick={() => getCompanionActions().setNavigatorSide(false)}>
          <X size={14} aria-hidden />
        </button>
      </div>
      <NavigatorTabs />
      <div className="browser-host-frame">
        <BrowserHostSlot active label="Navigator browser" />
      </div>
    </aside>
  );
}
