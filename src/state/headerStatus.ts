/** Derive compact header status copy from real operational signals. */

export type HeaderStatusInput = {
  backendOK: boolean | null;
  callActive: boolean;
  listening: boolean;
  busy: boolean;
  browserNavigating: boolean;
  waitingApproval?: boolean;
};

export function headerStatusMessage(input: HeaderStatusInput): string {
  if (input.backendOK === false) return "Connection unavailable.";
  if (input.callActive) return "On a call.";
  if (input.waitingApproval) return "Waiting for approval.";
  if (input.browserNavigating) return "Navigating.";
  if (input.busy) return "Working in the background.";
  if (input.listening) return "Listening.";
  return "Ready when you are.";
}
