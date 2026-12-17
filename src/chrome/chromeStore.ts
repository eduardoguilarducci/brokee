import { createSelectableStore, useSelectableStore } from "../state/selectableStore";
import type { PresentationState } from "../machines/presentation";
import { homeWorkspace, type WorkspaceView } from "../state/workspaceNavigation";

/**
 * Chrome — navigation / window chrome that changes on user routing.
 * Kept off the Domain bag so call/chat updates do not rebuild shell routing.
 */
export type ChromeState = {
  workspace: WorkspaceView;
  panelOpen: boolean;
  presentation: PresentationState;
  /** Navigator shown beside the call (wider window), like the Goal 1 prototype. */
  navigatorSide: boolean;
};

export const chromeStore = createSelectableStore<ChromeState>({
  workspace: homeWorkspace(),
  panelOpen: true,
  presentation: "idle",
  navigatorSide: false,
});

export function useChrome<S>(
  selector: (state: ChromeState) => S,
  isEqual?: (a: S, b: S) => boolean,
): S {
  return useSelectableStore(chromeStore, selector, isEqual);
}
