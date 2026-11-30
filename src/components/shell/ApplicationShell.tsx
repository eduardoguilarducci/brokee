import type { ReactNode } from "react";
import type { WorkspaceView } from "../../state/workspaceNavigation";
import { WorkspaceContainer } from "./WorkspaceContainer";

type Props = {
  workspace: WorkspaceView;
  header: ReactNode;
  toolbar: ReactNode;
  children: ReactNode;
  banner?: ReactNode;
};

export function ApplicationShell({
  workspace,
  header,
  toolbar,
  children,
  banner,
}: Props) {
  return (
    <div className="shell shell-brokee">
      <div className={`card brokee-card state-${workspace.type}`}>
        <div className="brokee-layout">
          <div className="brokee-main-column">
            {header}
            {banner}
            <WorkspaceContainer view={workspace}>{children}</WorkspaceContainer>
          </div>
          {toolbar}
        </div>
      </div>
    </div>
  );
}
