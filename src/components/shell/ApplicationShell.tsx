import type { ReactNode } from "react";
import type { WorkspaceView } from "../../state/workspaceNavigation";
import { WorkspaceContainer } from "./WorkspaceContainer";

type Props = {
  workspace: WorkspaceView;
  header: ReactNode;
  toolbar: ReactNode;
  children: ReactNode;
  banner?: ReactNode;
  /** Shown right of the toolbar, like the Goal 1 prototype (Amor's browser during a call). */
  side?: ReactNode;
};

export function ApplicationShell({
  workspace,
  header,
  toolbar,
  children,
  banner,
  side,
}: Props) {
  return (
    <div className="shell shell-amor">
      <div className={`card amor-card state-${workspace.type}`}>
        <div className={`amor-layout${side ? " has-side" : ""}`}>
          <div className="amor-main-column">
            {header}
            {banner}
            <WorkspaceContainer view={workspace}>{children}</WorkspaceContainer>
          </div>
          {toolbar}
          {side}
        </div>
      </div>
    </div>
  );
}
