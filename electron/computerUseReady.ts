/** Pure readiness check — safe to unit-test without Electron. */

export type ComputerUsePrerequisites = {
  screenRecording: boolean;
  accessibility: boolean;
};

export function computerUseReady(prereq: ComputerUsePrerequisites): boolean {
  return prereq.screenRecording && prereq.accessibility;
}
