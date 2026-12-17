/**
 * The CRM caller lookup is the navigation engine's first learned workflow.
 * Its per-CRM recipe (search box, phone spelling that worked, search page,
 * Enter-to-search) is stored in the workflow registry as declarative steps, so
 * it gets versioning, lifecycle states, scope and telemetry like any other
 * workflow. Input references only: the phone number or name is never stored.
 */
import type { ObjectiveHandler } from "../navigation/engine";
import type { NavigationWorkflow, WorkflowStep } from "../navigation/types";
import type { CallerIdentity } from "./callerMatch";
import { findCallerInCrm, type CrmRecipe, type LookupResult, type LookupStep, type PageDriver } from "./lookupRunner";
import type { PhoneQueryKind } from "./phone";

const PHONE_PREFIX = "phone_query:";

export function recipeToSteps(recipe: CrmRecipe): WorkflowStep[] {
  const locator = { concept: "search", role: "textbox", css: recipe.inputSelector ?? undefined };
  const steps: WorkflowStep[] = [];
  if (recipe.searchPageUrl) steps.push({ checkpoint: "search_page", actions: [{ kind: "navigate", url: recipe.searchPageUrl }] });
  steps.push({
    checkpoint: "search",
    actions: [
      { kind: "fill", locator, value: { input: recipe.phoneKind ? `${PHONE_PREFIX}${recipe.phoneKind}` : "name_query" } },
      ...(recipe.submitWithEnter ? [{ kind: "press" as const, locator, key: "Enter" as const }] : []),
    ],
  });
  return steps;
}

export function workflowToRecipe(wf: Pick<NavigationWorkflow, "steps" | "appId" | "updatedAt">): CrmRecipe | null {
  const search = wf.steps.find((s) => s.checkpoint === "search");
  const fill = search?.actions.find((a) => a.kind === "fill");
  if (!fill || fill.kind !== "fill") return null;
  const nav = wf.steps.find((s) => s.checkpoint === "search_page")?.actions[0];
  const input = "input" in fill.value ? fill.value.input : "";
  return {
    origin: wf.appId,
    inputSelector: fill.locator.css ?? null,
    phoneKind: input.startsWith(PHONE_PREFIX) ? (input.slice(PHONE_PREFIX.length) as PhoneQueryKind) : null,
    searchPageUrl: nav && nav.kind === "navigate" ? nav.url : null,
    submitWithEnter: Boolean(search?.actions.some((a) => a.kind === "press")),
    updatedAt: wf.updatedAt,
  };
}

export function sameRecipe(a: CrmRecipe | null, b: CrmRecipe | null): boolean {
  if (!a || !b) return false;
  return a.inputSelector === b.inputSelector && a.phoneKind === b.phoneKind && (a.searchPageUrl ?? null) === (b.searchPageUrl ?? null) && Boolean(a.submitWithEnter) === Boolean(b.submitWithEnter);
}

export type FindCustomerContext = {
  who: CallerIdentity;
  openRecord: boolean;
  skipPhone?: boolean;
  isCancelled: () => boolean;
  /** The broker can see the CRM (live view in the call screen). */
  watch?: () => boolean;
  onStep?: (steps: LookupStep[]) => void;
  onResult: (r: LookupResult) => void;
};

/**
 * find_customer for the navigation engine: the CRM-agnostic lookup runner,
 * with its recipe read from (and learned into) the workflow registry.
 */
export function findCustomerHandler(deps: {
  pageDriver: () => PageDriver;
  baseUrl: () => string;
  /** Recipe saved before the engine existed (crm settings file), used once to seed the registry. */
  fallbackRecipe: (origin: string) => CrmRecipe | null;
  context: (requestId: string) => FindCustomerContext | null;
}): ObjectiveHandler {
  return async ({ request, workflow, token }) => {
    const ctx = deps.context(request.id);
    if (!ctx) return { ok: false, output: {} as Record<string, string>, message: "Unknown lookup.", replayed: false };
    const base = deps.baseUrl();
    let origin = base;
    try {
      origin = new URL(base).origin;
    } catch {
      // keep as is
    }
    const recipe = (workflow ? workflowToRecipe(workflow) : null) ?? deps.fallbackRecipe(origin);
    const result = await findCallerInCrm(deps.pageDriver(), {
      baseUrl: base,
      who: ctx.who,
      recipe,
      openRecord: ctx.openRecord,
      skipPhone: ctx.skipPhone,
      deadlineMs: request.deadlineMs ?? 15_000,
      isCancelled: () => token.cancelled || ctx.isCancelled(),
      watch: ctx.watch,
      onStep: ctx.onStep,
    });
    ctx.onResult(result);
    const answered = result.status === "found" || result.status === "ambiguous" || result.status === "not_found";
    return {
      ok: answered,
      output: { status: result.status } as Record<string, string>,
      message: result.status === "error" ? result.message : result.status,
      replayed: Boolean(recipe && result.recipe && sameRecipe(recipe, result.recipe)),
      learned: result.status === "found" && result.recipe ? { steps: recipeToSteps(result.recipe), success: [], fingerprint: "crm-search" } : null,
    };
  };
}
