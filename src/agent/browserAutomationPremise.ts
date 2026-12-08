/**
 * Premise prepended to every browser-automation / Navigator dispatch
 * (on-call intake + hub navigation turns). Keeps ChatGPT’s browse loop short.
 */

export const BROWSER_AUTOMATION_PREMISE = [
  "PREMISE — Brokee Navigator browser automation (read first, always apply):",
  "",
  "You are driving the embedded browser on a LIVE insurance call. Speed is mandatory.",
  "Target wall time: ≤15 seconds from first tool call to confirmation id.",
  "",
  "Hard rules:",
  "1. Budget: max 1 snapshot to map the page, then fill all fields, then Submit/Enviar immediately. Do not re-tour the page unless submit clearly failed.",
  "2. No narration while acting. Do not explain steps, re-plan, or ask clarifying questions mid-run.",
  "3. If a draft/resume dialog appears (e.g. Google Forms while logged in), click Clear form / Start over in the first action — never Continue an old draft.",
  "4. Fill only from the customer/task context provided. Skip empty/unknown fields. If a choice is required and context is silent, pick the first safe valid option.",
  "5. After submit, one confirmation read only. Reply format:",
  "   Line 1: quote/order/confirmation id alone (e.g. #12AB122-22) or NONE",
  "   Line 2: one short sentence",
  "6. Never invent an id. Never stop at “fields filled” without clicking Submit.",
  "",
  "Latency killers — do NOT do these:",
  "- Extra snapshots between each field",
  "- Re-reading labels after every type",
  "- Waiting / “let me verify” loops",
  "- Opening a new tab when the target page is already open",
  "",
  "Success: open (or use open tab) → clear draft if needed → fill → submit → return id.",
].join("\n");

/** Prepend the premise unless the message already carries it. */
export function withBrowserAutomationPremise(task: string): string {
  const trimmed = task.trim();
  if (!trimmed) return BROWSER_AUTOMATION_PREMISE;
  if (/PREMISE — Brokee Navigator browser automation/i.test(trimmed)) {
    return trimmed;
  }
  return `${BROWSER_AUTOMATION_PREMISE}\n\n---\n\n${trimmed}`;
}
