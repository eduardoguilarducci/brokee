/**
 * Unit tests for the navigation engine's pure parts (no browser).
 * Browser scenarios: npm run test:nav-e2e.
 */
import { engineLine } from "../crm/crmLookupState";
import { recipeToSteps, sameRecipe, workflowToRecipe } from "../crm/recipeWorkflow";
import { isConsequential } from "./executor";
import { navPageScript } from "./pageRuntime";
import { diffObservations, compactForModel } from "./observation";
import { planPage, validateAssignments } from "./planner";
import { GeminiLiveProvider } from "./providers";
import { MemoryStore, WorkflowRegistry, leaksInputs } from "./registry";
import { route } from "./router";
import { mapFields, expandInputs } from "./semantic";
import { NavigationTelemetry, percentile } from "./telemetry";
import type { ElementInfo, NavigationOutcome, NavigationRequest, PageObservation, WorkflowStep } from "./types";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

let n = 0;
const el = (label: string, extra: Partial<ElementInfo> = {}): ElementInfo => ({ ref: `e${++n}`, role: "textbox", tag: "input", label, enabled: true, ...extra });
const obs = (elements: ElementInfo[], extra: Partial<PageObservation> = {}): PageObservation => ({
  id: "o",
  at: Date.now(),
  sessionId: "s",
  url: "https://crm.example/new",
  title: "New",
  stateVersion: "v1",
  fingerprint: "fp1",
  source: "dom",
  headings: [],
  elements,
  dialogs: [],
  errors: [],
  signedOut: false,
  ms: 1,
  ...extra,
});

// ——— semantic mapping ———
{
  const fields = [el("Insured First Name"), el("Surname"), el("Primary Phone", { type: "tel" }), el("E-mail Address"), el("Work Phone"), el("DOB"), el("Zip/Postal Code")];
  const { mapped, unmapped } = mapFields(fields, ["first_name", "last_name", "phone", "email", "date_of_birth", "zip"]);
  const by = Object.fromEntries(mapped.map((m) => [m.concept, m.label]));
  assert(by.first_name === "Insured First Name", "insured first name → first_name");
  assert(by.last_name === "Surname", "surname → last_name");
  assert(by.phone === "Primary Phone", "work phone is not the phone");
  assert(by.email === "E-mail Address", "e-mail");
  assert(by.date_of_birth === "DOB", "dob");
  assert(by.zip === "Zip/Postal Code", "zip");
  assert(unmapped.length === 0, `all mapped, left ${unmapped}`);
  const e = expandInputs({ full_name: "Maria Lopez" });
  assert(e.first_name === "Maria" && e.last_name === "Lopez", "full name splits");
}

// ——— planner: split vs full name, sensitive never planned ———
{
  const p = planPage(obs([el("Customer Name"), el("Phone"), el("SSN", { sensitive: true })]), { first_name: "Maria", last_name: "Lopez", phone: "5125550142", ssn: "123456789" });
  const concepts = p.step.actions.map((a) => ("value" in a && "input" in a.value ? a.value.input : ""));
  assert(concepts.includes("full_name") && !concepts.includes("first_name"), `full name field gets the full name: ${concepts}`);
  assert(!concepts.includes("ssn"), "SSN never planned");
  assert(p.step.actions.every((a) => !("locator" in a) || !a.locator?.ref), "saved locators carry no per-page refs");
}

// ——— model output validation ———
{
  const o = obs([el("Best number", { ref: "a1" }), el("Password", { ref: "a2", sensitive: true }), el("Go", { ref: "a3", role: "button" })]);
  const ok = validateAssignments({ assignments: [{ input: "phone", ref: "a1" }, { input: "phone", ref: "a2" }, { input: "email", ref: "zz" }, { input: "notes", ref: "a3" }, { input: "evil", ref: "a1" }] }, o, ["phone", "email", "notes"]);
  assert(ok.length === 1 && ok[0].ref === "a1", `only the valid assignment survives: ${JSON.stringify(ok)}`);
  assert(validateAssignments("not json", o, ["phone"]).length === 0, "garbage rejected");
  const text = compactForModel(obs([el("Phone", { value: "5125550142" })]));
  assert(!text.includes("5125550142"), "model never sees field values");
}

// ——— registry: no customer values, lifecycle, scope ———
{
  const store = new MemoryStore();
  const reg = new WorkflowRegistry(store);
  const steps: WorkflowStep[] = [{ actions: [{ kind: "fill", locator: { concept: "first_name", label: "First Name" }, value: { input: "first_name" } }] }];
  const leaky: WorkflowStep[] = [{ actions: [{ kind: "fill", locator: { label: "First Name" }, value: { literal: "Maria" } }] }];
  assert(leaksInputs(leaky, [], { first_name: "Maria" }).length === 1, "literal customer value detected");
  let threw = false;
  try {
    reg.remember({ objective: "fill_form", appId: "https://a", fingerprint: "f", scope: { orgId: "o1", userId: null }, inputs: ["first_name"], steps: leaky, success: [], provenance: "discovered_structured", boundInputs: { first_name: "Maria" }, ms: 10 });
  } catch {
    threw = true;
  }
  assert(threw, "registry refuses plans with customer values");
  const wf = reg.remember({ objective: "fill_form", appId: "https://a", fingerprint: "f", scope: { orgId: "o1", userId: null }, inputs: ["first_name"], steps, success: [], provenance: "discovered_structured", boundInputs: { first_name: "Maria" }, ms: 10 });
  assert(wf.state === "candidate", "starts as candidate");
  reg.recordRun(wf.id, { ok: true, ms: 9 });
  assert(reg.get(wf.id)!.state === "validated", "validated after 2 successes");
  for (let i = 0; i < 3; i++) reg.recordRun(wf.id, { ok: true, ms: 9 });
  assert(reg.get(wf.id)!.state === "active", "active after 5");
  assert(!reg.match({ objective: "fill_form", appId: "https://a", scope: { orgId: "o2", userId: "u" } }), "other org never sees it");
  assert(reg.match({ objective: "fill_form", appId: "https://a", scope: { orgId: "o1", userId: "u9" } })?.id === wf.id, "same org shares it");
  const v2 = reg.remember({ objective: "fill_form", appId: "https://a", fingerprint: "g", scope: { orgId: "o1", userId: null }, inputs: ["first_name"], steps, success: [], provenance: "repaired", parentId: wf.id, boundInputs: {}, ms: 10 });
  assert(v2.version === 2, "repair is a new version");
  reg.recordRun(v2.id, { ok: true, ms: 9 });
  assert(reg.get(wf.id)!.state === "superseded", "validated repair supersedes the parent");
  reg.recordRun(v2.id, { ok: false, ms: 9 });
  reg.recordRun(v2.id, { ok: false, ms: 9 });
  assert(reg.get(v2.id)!.state === "degraded", "failures degrade");
  assert(!JSON.stringify(store.load()).includes("Maria"), "store holds no customer values");
}

// ——— router ———
{
  const request: NavigationRequest = { id: "r", source: "text", objective: "fill_form", inputs: {}, target: { url: "https://a" }, scope: { orgId: "o", userId: "u" } };
  const base = { request, workflow: null, workflowGaps: [], observation: obs([]), apiAvailable: false, resolverAvailable: false, resolverSimulated: false, realtime: new GeminiLiveProvider().availability(), humanAvailable: false };
  const r1 = route(base);
  assert(r1.strategy === "structured" && r1.skipped.some((s) => s.strategy === "adaptive_ai"), "structured first, model skipped with a reason");
  assert(r1.skipped.find((s) => s.strategy === "realtime_visual")?.reason.includes("off"), "realtime skipped: flag off");
  const r2 = route({ ...base, observation: obs([], { signedOut: true }) });
  assert(r2.strategy === "human" && /credentials/.test(r2.reasons[0]), "sign-in goes to the human");
  const wf = new WorkflowRegistry(new MemoryStore()).remember({ objective: "fill_form", appId: "https://a", fingerprint: "f", scope: { orgId: "o", userId: null }, inputs: [], steps: [], success: [], provenance: "configured", boundInputs: {}, ms: 1 });
  assert(route({ ...base, workflow: wf }).order[0] === "known_workflow", "known workflow first");
  assert(route({ ...base, workflow: wf, workflowGaps: ["email"] }).order[0] === "structured", "workflow that doesn't cover the inputs is skipped");
}

// ——— observation diff ———
{
  const a = obs([el("First Name", { ref: "x" })]);
  assert(diffObservations(a, { ...a }).length === 0, "same version: no change");
  const b = obs([el("First Name", { ref: "x" }), el("Vehicle Year")], { stateVersion: "v2" });
  assert(diffObservations(a, b).includes("fields_added"), "new field");
  const c = obs(a.elements, { stateVersion: "v3", dialogs: ["Session expiring"] });
  assert(diffObservations(a, c).includes("dialog_opened"), "dialog");
  const d = obs(a.elements, { stateVersion: "v4", url: "https://crm.example/list" });
  assert(diffObservations(a, d).includes("navigation"), "navigation");
}

// ——— consequential actions ———
assert(isConsequential({ kind: "click", locator: { label: "Save Customer" } }), "save is consequential");
assert(isConsequential({ kind: "click", locator: { label: "Delete" } }), "delete is consequential");
assert(!isConsequential({ kind: "click", locator: { label: "Next" } }), "next is not");
assert(isConsequential({ kind: "click", locator: { label: "Go" }, consequential: true }), "flag wins");

// ——— telemetry ———
{
  assert(percentile([1, 2, 3, 4, 100], 50) === 3 && percentile([1, 2, 3, 4, 100], 95) === 100, "percentiles");
  const t = new NavigationTelemetry();
  const out = (reused: boolean, llm: number, path: NavigationOutcome["path"], repaired = false): NavigationOutcome => ({
    requestId: "r", ok: true, state: "completed", strategy: path[path.length - 1], path, workflowId: null, workflowReused: reused, repaired, output: {}, message: "",
    metrics: { totalMs: 100, stages: { observe: 5 }, llmCalls: llm, tokens: 0, observations: 1, actions: 3, duplicateActionsPrevented: 0, humanInterventions: 0 },
  });
  t.record(out(false, 1, ["structured", "adaptive_ai"]), { objective: "fill_form", appId: "a" });
  t.record(out(true, 0, ["known_workflow"]), { objective: "fill_form", appId: "a" });
  t.record(out(true, 0, ["known_workflow", "structured"], true), { objective: "fill_form", appId: "a" });
  t.record(out(true, 0, ["known_workflow"]), { objective: "fill_form", appId: "a" });
  const s = t.summary();
  assert(s.kpis.workflowReuseRate === 0.75, `reuse ${s.kpis.workflowReuseRate}`);
  assert(s.kpis.llmCallsPerCompletedRequest === 0.25, `density ${s.kpis.llmCallsPerCompletedRequest}`);
  assert(Math.abs((s.kpis.workflowRepairRate ?? 0) - 1 / 3) < 1e-9, `repair ${s.kpis.workflowRepairRate}`);
}

// ——— CRM recipe ⇄ workflow (the first learned workflow) ———
{
  const recipe = { origin: "https://crm.example", inputSelector: "input[aria-label=\"Search\"]", phoneKind: "dashed" as const, searchPageUrl: "https://crm.example/contacts", submitWithEnter: true, updatedAt: "2026-12-17T00:00:00Z" };
  const steps = recipeToSteps(recipe);
  const back = workflowToRecipe({ steps, appId: recipe.origin, updatedAt: recipe.updatedAt });
  assert(back && sameRecipe(recipe, back), `round trip: ${JSON.stringify(back)}`);
  assert(leaksInputs(steps, [], { phone: "305-555-0117" }).length === 0, "recipe stores no phone");
  assert(engineLine({ engine: { strategy: "known_workflow", reused: true, llmCalls: 0 } }) === "saved workflow · no model", "engine line");
  assert(engineLine({}) === null, "no engine, no line");
}

// ——— page script survives bundlers that inject __name ———
{
  const src = navPageScript({ op: "observe" });
  assert(src.includes("const __name = (f) => f"), "shim present");
  new Function(src);
}

console.log("navigation tests passed");
