/**
 * Navigation engine host (main process), behind the AMOR_NAV_ENGINE flag.
 *
 * - One engine for the app; the CRM view is its first browser surface.
 * - Workflow registry persisted in userData (amor-nav-workflows.json). It holds
 *   plans with input references only; the registry refuses customer values.
 * - The model used for unfamiliar fields is the one the broker configured for
 *   Lessons (key stays in this process). No model configured = structured only.
 * - Realtime visual (Gemini Live) stays unavailable unless AMOR_NAV_REALTIME=1
 *   and a key is present, and the streaming client is not built yet.
 */
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import os from "node:os";
import { NavigationEngine, type EngineOptions, type NavigationHandle, type ObjectiveHandler } from "../src/navigation/engine";
import { ModelFieldResolver } from "../src/navigation/planner";
import { GeminiLiveProvider } from "../src/navigation/providers";
import { WorkflowRegistry, type RegistryStore } from "../src/navigation/registry";
import type { NavigationEvent, NavigationRequest, NavigationWorkflow } from "../src/navigation/types";
import type { NavDriver } from "../src/navigation/observation";
import type { EffectiveLlmConfig } from "../src/lessons/modelSettings";

export function navEngineEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|on|yes)$/i.test(env.AMOR_NAV_ENGINE ?? "");
}

/** Who the browser profile and the learned workflows belong to. */
export function navigationScope(env: NodeJS.ProcessEnv = process.env): { orgId: string; userId: string } {
  let user = "local";
  try {
    user = os.userInfo().username || "local";
  } catch {
    // keep "local"
  }
  return { orgId: env.AMOR_ORG_ID?.trim() || "local", userId: env.AMOR_USER_ID?.trim() || user };
}

export class FileRegistryStore implements RegistryStore {
  constructor(private readonly file: string) {}
  load(): NavigationWorkflow[] {
    try {
      if (!existsSync(this.file)) return [];
      const raw = JSON.parse(readFileSync(this.file, "utf8")) as { workflows?: NavigationWorkflow[] };
      return Array.isArray(raw.workflows) ? raw.workflows : [];
    } catch (err) {
      console.warn("[nav] could not read workflows", err);
      return [];
    }
  }
  save(all: NavigationWorkflow[]): void {
    try {
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, workflows: all }, null, 2));
      renameSync(tmp, this.file);
    } catch (err) {
      console.warn("[nav] could not save workflows", err);
    }
  }
}

export class NavigationService {
  readonly engine: NavigationEngine;
  readonly registry: WorkflowRegistry;
  readonly scope = navigationScope();
  private seq = 0;

  constructor(opts: {
    file: string;
    llm: () => EffectiveLlmConfig | null;
    handlers: Partial<Record<NavigationRequest["objective"], ObjectiveHandler>>;
    emit: (channel: string, payload: unknown) => void;
  }) {
    this.registry = new WorkflowRegistry(new FileRegistryStore(opts.file));
    const engineOpts: EngineOptions = {
      registry: this.registry,
      // Read on every request, so a model configured later in Settings is picked up.
      get resolver() {
        const llm = opts.llm();
        return llm ? new ModelFieldResolver(llm) : null;
      },
      realtime: new GeminiLiveProvider({ enabled: /^(1|true)$/i.test(process.env.AMOR_NAV_REALTIME ?? ""), apiKey: process.env.GEMINI_API_KEY ?? null }),
      handlers: opts.handlers,
      humanAvailable: true,
    };
    this.engine = new NavigationEngine(engineOpts);
    this.emit = opts.emit;
  }

  private readonly emit: (channel: string, payload: unknown) => void;

  /** Start a request on a surface; events stream to the renderer as nav:event. */
  start(input: Omit<NavigationRequest, "id" | "scope"> & { id?: string }, driver: NavDriver): NavigationHandle {
    const req: NavigationRequest = { ...input, id: input.id ?? `nav_${Date.now().toString(36)}_${++this.seq}`, scope: this.scope };
    const h = this.engine.request(req, driver);
    h.subscribe((e: NavigationEvent) => {
      // Never forward input values to the renderer log.
      this.emit("nav:event", { requestId: req.id, event: e });
      if (e.type === "StrategySelected") console.log(`[nav] ${req.id} ${req.objective}: ${e.choice.strategy} (${e.choice.reasons.join(" ")})`);
      if (e.type === "NavigationCompleted") {
        const o = e.outcome;
        console.log(`[nav] ${req.id} → ${o.state} in ${o.metrics.totalMs} ms via ${o.path.join("→") || "-"}; model calls ${o.metrics.llmCalls}; reused ${o.workflowReused}; stages ${JSON.stringify(o.metrics.stages)}`);
      }
    });
    return h;
  }

  summary() {
    return { enabled: true, scope: this.scope, registry: this.registry.summary(), telemetry: this.engine.telemetry.summary() };
  }
}
