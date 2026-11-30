import type { ReactNode } from "react";
import type { WorkspaceView } from "../../state/workspaceNavigation";

type Props = {
  view: WorkspaceView;
  children: ReactNode;
};

export function WorkspaceContainer({ view, children }: Props) {
  return (
    <main
      className="workspace-container no-drag"
      data-workspace={view.type}
      aria-label={`${view.type} workspace`}
    >
      {children}
    </main>
  );
}
