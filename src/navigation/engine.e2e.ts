/**
 * End-to-end tests AND benchmark for the navigation engine, in a real browser
 * (Playwright + Chromium) against made-up insurance apps (testApps.ts).
 *
 *   npm run test:nav-e2e            # assertions
 *   npm run bench:nav               # same scenarios, 3 repetitions, writes
 *                                   # docs/navigation/benchmark-results.{json,md}
 *
 * Model latency is SIMULATED here (SimulatedFieldResolver, fixed 1200 ms, and
 * the "model per step" baseline, 1200 ms per step). It is a stand-in, not a
 * measurement of any real model, and every row that used it is marked.
 * Failed runs are kept in the results.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { NavigationEngine } from "./engine";
import { observe, type NavDriver } from "./observation";
import { SimulatedFieldResolver } from "./planner";
import { launchChromium, playwrightDriver, type PwBrowser } from "./playwrightDriver";
import { MemoryStore, WorkflowRegistry } from "./registry";
import { CUSTOMER, startTestApps, type TestServer } from "./testApps";
import type { NavigationEvent, NavigationOutcome, NavigationRequest } from "./types";

const BENCH = process.argv.includes("--bench");
const REPS = BENCH ? 3 : 1;
const SIM_MS = 1200;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

type Row = {
  scenario: string;
  approach: string;
  run: number;
  ok: boolean;
  expectedOk: boolean;
  ms: number;
  llmCalls: number;
  actions: number;
  path: string;
  simulatedModel: boolean;
  appWaitMs: number;
  message: string;
};
const rows: Row[] = [];
const failures: string[] = [];

let reqSeq = 0;
function req(server: TestServer, app: string, objective: NavigationRequest["objective"], inputs: Record<string, string>, extra: Partial<NavigationRequest> = {}, appKey = app): NavigationRequest {
  return {
    id: `r${++reqSeq}`,
    source: "agent",
    objective,
    inputs,
    // All test apps share one origin, so each gets its own app id (as different CRMs would).
    target: { url: `${server.url}/${app}/new`, appId: `${server.url}/${appKey}` },
    scope: { orgId: "org-test", userId: "user-1" },
    preApproved: true,
    deadlineMs: 20_000,
    ...extra,
  };
}

function record(scenario: string, approach: string, run: number, o: NavigationOutcome, expectedOk: boolean, simulated: boolean) {
  rows.push({
    scenario,
    approach,
    run,
    ok: o.ok,
    expectedOk,
    ms: o.metrics.totalMs,
    llmCalls: o.metrics.llmCalls,
    actions: o.metrics.actions,
    path: o.path.join(" → "),
    simulatedModel: simulated,
    appWaitMs: o.metrics.stages.app_wait ?? 0,
    message: o.message,
  });
}

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(`${name}: ${(err as Error).message}`);
    console.log(`  ✗ ${name}: ${(err as Error).message}`);
  }
}

/**
 * Baseline: how Amor's Navigator works today (snapshot → model → one action,
 * repeated). The model is simulated with a fixed delay; the browser work is real.
 */
async function modelPerStepBaseline(driver: NavDriver, url: string, fills: Array<{ label: string; value: string; select?: boolean }>, save: string): Promise<{ ms: number; ok: boolean; llmCalls: number }> {
  const t = performance.now();
  await driver.load(url);
  let calls = 0;
  for (const f of [...fills, { label: save, value: "", click: true } as { label: string; value: string; select?: boolean; click?: boolean }]) {
    await observe(driver, "baseline");
    calls += 1;
    await new Promise((r) => setTimeout(r, SIM_MS));
    const action = (f as { click?: boolean }).click
      ? { kind: "click" as const, locator: { label: f.label, role: "button" } }
      : f.select
        ? { kind: "select" as const, locator: { label: f.label }, value: f.value }
        : { kind: "fill" as const, locator: { label: f.label }, value: f.value };
    const r = (await driver.exec({ op: "run", actions: [action] })) as { results: Array<{ ok: boolean }> };
    if (!r.results[0]?.ok) return { ms: performance.now() - t, ok: false, llmCalls: calls };
  }
  await driver.waitForLoad(3000);
  await observe(driver, "baseline");
  calls += 1;
  await new Promise((r) => setTimeout(r, SIM_MS)); // model confirms it's done
  return { ms: performance.now() - t, ok: true, llmCalls: calls };
}

async function main() {
  const server = await startTestApps();
  const browser: PwBrowser = await launchChromium();
  const page = await browser.newPage();
  const driver = playwrightDriver(page);
  const sim = new SimulatedFieldResolver(SIM_MS);
  const fresh = (opts: Partial<ConstructorParameters<typeof NavigationEngine>[0]> = {}) => {
    const store = new MemoryStore();
    const registry = new WorkflowRegistry(store);
    return { store, registry, engine: new NavigationEngine({ registry, ...opts }) };
  };
  const run = async (engine: NavigationEngine, r: NavigationRequest, onEvent?: (e: NavigationEvent, h: ReturnType<NavigationEngine["request"]>) => void) => {
    const h = engine.request(r, driver);
    if (onEvent) h.subscribe((e) => onEvent(e, h));
    return h.outcome;
  };

  console.log(`Navigation engine e2e${BENCH ? " + benchmark" : ""} against ${server.url}`);

  for (let rep = 1; rep <= REPS; rep++) {
    console.log(`\nRun ${rep}/${REPS}`);

    // 1–2. Standard 15-field form: discover (no model), then replay.
    {
      const { engine, registry, store } = fresh();
      server.reset();
      await check("1. 15-field form, first visit: structured, no model", async () => {
        const o = await run(engine, req(server, "a", "create_customer", CUSTOMER));
        record("01 15-field form", "engine: first visit (structured)", rep, o, true, false);
        assert(o.ok, o.message);
        assert(o.metrics.llmCalls === 0, "no model calls");
        assert(o.path[0] === "structured", `path ${o.path}`);
        const saved = server.submissions[0]?.data ?? {};
        assert(server.submissions.length === 1, `saved ${server.submissions.length}x`);
        assert(saved.first_name === "Maria" && saved.last_name === "Lopez" && saved.phone === "(512) 555-0142", "core fields");
        assert(saved.state === "TX" && saved.lob === "Auto" && saved.marital === "Married" && saved.gender === "Female", "selects");
        assert(Object.values(saved).filter(Boolean).length === 15, `15 fields filled, got ${Object.values(saved).filter(Boolean).length}`);
      });
      await check("2. Same form again: replays the saved workflow, zero model calls", async () => {
        const o = await run(engine, req(server, "a", "create_customer", { ...CUSTOMER, first_name: "Ana", last_name: "Ruiz" }));
        record("02 learned workflow replay", "engine: known workflow", rep, o, true, false);
        assert(o.ok && o.workflowReused && o.path[0] === "known_workflow", `${o.message} ${o.path}`);
        assert(o.metrics.llmCalls === 0, "no model calls");
        assert(server.submissions[1]?.data.first_name === "Ana", "new values used");
        const wf = registry.all()[0];
        assert(wf.state === "validated", `promoted to validated, is ${wf.state}`);
        const json = JSON.stringify(store.load());
        for (const v of ["Maria", "Lopez", "Ana", "Ruiz", "555-0142", "example.com", "Austin", "78701"]) assert(!json.includes(v), `registry leaks ${v}`);
      });
      if (BENCH) {
        const fills = [
          ["First Name", "Maria"], ["Last Name", "Lopez"], ["Date of Birth", "03/09/1981"], ["Phone", "(512) 555-0142"], ["Email", "m@example.com"],
          ["Street Address", "12 Main St"], ["City", "Austin"], ["State", "TX", 1], ["ZIP Code", "78701"], ["Gender", "Female", 1],
          ["Marital Status", "Married", 1], ["Occupation", "Teacher"], ["Line of Business", "Auto", 1], ["Current Carrier", "Acme"], ["Effective Date", "01/15/2027"],
        ].map(([label, value, select]) => ({ label: String(label), value: String(value), select: Boolean(select) }));
        const b = await modelPerStepBaseline(driver, `${server.url}/a/new`, fills, "Save Customer");
        rows.push({ scenario: "01 15-field form", approach: "baseline: model per step (today's Navigator shape)", run: rep, ok: b.ok, expectedOk: true, ms: Math.round(b.ms), llmCalls: b.llmCalls, actions: 16, path: "model loop", simulatedModel: true, appWaitMs: 0, message: "" });
        console.log(`  · baseline model-per-step: ${Math.round(b.ms)} ms, ${b.llmCalls} simulated model calls`);
      }

      // 9–10. Same app after a redesign.
      await check("9. Redesign changed every id and name: replay still works (labels + concepts)", async () => {
        const o = await run(engine, req(server, "a2", "create_customer", CUSTOMER, {}, "a"));
        record("09 changed selectors (ids)", "engine: known workflow", rep, o, true, false);
        assert(o.ok && o.workflowReused && !o.repaired, `${o.message} ${o.path}`);
      });
      const engineWithModel = new NavigationEngine({ registry, resolver: sim });
      await check("10. Redesign renamed the phone field: self-heals one step, saves v2", async () => {
        const o = await run(engineWithModel, req(server, "a3", "create_customer", CUSTOMER, {}, "a"));
        record("10 changed labels (self-heal)", "engine: replay + repair (simulated model)", rep, o, true, true);
        assert(o.ok && o.repaired, `${o.message} ${o.path}`);
        assert(o.metrics.llmCalls === 1, `one model call for the repair, got ${o.metrics.llmCalls}`);
        const v2 = registry.all().find((w) => w.id === o.workflowId);
        assert(v2?.version === 2 && v2.parentId, "new version linked to its parent");
        const o2 = await run(engineWithModel, req(server, "a3", "create_customer", CUSTOMER, {}, "a"));
        record("10 changed labels (self-heal)", "engine: replay of repaired v2", rep, o2, true, false);
        assert(o2.ok && o2.workflowReused && !o2.repaired && o2.metrics.llmCalls === 0, `repaired version replays: ${o2.message}`);
      });
    }

    // 3–5. Unfamiliar labels.
    {
      server.reset();
      const { engine } = fresh();
      await check("3. Unfamiliar labels, no model: stops and names the fields, saves nothing", async () => {
        const o = await run(engine, req(server, "b", "create_customer", CUSTOMER));
        record("03 unfamiliar labels", "engine: structured only (no model)", rep, o, false, false);
        assert(!o.ok && /phone|email/.test(o.message), o.message);
        assert(server.submissions.length === 0, "no partial record saved");
      });
      const { engine: e2, registry } = fresh({ resolver: sim });
      await check("4. Unfamiliar labels with a model: one model call for the leftovers", async () => {
        const inputs = { first_name: "Maria", last_name: "Lopez", phone: "(512) 555-0142", email: "m@example.com", date_of_birth: "03/09/1981", city: "Austin", zip: "78701" };
        const o = await run(e2, req(server, "b", "create_customer", inputs));
        record("04 unfamiliar labels", "engine: structured → adaptive (simulated model)", rep, o, true, true);
        assert(o.ok, o.message);
        assert(o.path.join(",") === "structured,adaptive_ai", `path ${o.path}`);
        assert(o.metrics.llmCalls === 1, `1 model call, got ${o.metrics.llmCalls}`);
        assert(server.submissions[0]?.data.a3 === "(512) 555-0142", "phone placed by the model");
        const o2 = await run(e2, req(server, "b", "create_customer", inputs));
        record("05 unfamiliar labels replay", "engine: known workflow", rep, o2, true, false);
        assert(o2.ok && o2.workflowReused && o2.metrics.llmCalls === 0, `5. replay without the model: ${o2.message}`);
        assert(registry.all()[0].provenance === "discovered_ai", "provenance recorded");
      });
    }

    // 6. Multi-step wizard.
    {
      server.reset();
      const { engine } = fresh();
      await check("6. Three-page wizard: discovers page by page, then replays", async () => {
        const inputs = { first_name: "Maria", last_name: "Lopez", date_of_birth: "03/09/1981", phone: "(512) 555-0142", email: "m@example.com", street: "12 Main St", city: "Austin", state: "TX", zip: "78701" };
        const o = await run(engine, req(server, "c", "create_customer", inputs));
        record("06 multi-step wizard", "engine: first visit (structured)", rep, o, true, false);
        assert(o.ok, o.message);
        assert(server.submissions[0]?.data.zip === "78701" && server.submissions[0]?.data.phone === "(512) 555-0142", "all pages saved");
        const o2 = await run(engine, req(server, "c", "create_customer", inputs));
        record("06 multi-step wizard", "engine: known workflow", rep, o2, true, false);
        assert(o2.ok && o2.workflowReused, o2.message);
      });
    }

    // 7. Conditional fields.
    {
      server.reset();
      const { engine } = fresh();
      await check("7. Choosing Auto reveals vehicle fields: conditional step, replays for Home too", async () => {
        const auto = { first_name: "Maria", last_name: "Lopez", line_of_business: "Auto", vehicle_year: "2021", vehicle_make: "Toyota", vehicle_model: "Corolla" };
        const o = await run(engine, req(server, "d", "create_customer", auto));
        record("07 conditional fields", "engine: first visit (structured)", rep, o, true, false);
        assert(o.ok, o.message);
        assert(server.submissions[0]?.data.vmake === "Toyota", "vehicle fields filled");
        const o2 = await run(engine, req(server, "d", "create_customer", { first_name: "Ana", last_name: "Ruiz", line_of_business: "Home" }));
        record("07 conditional fields", "engine: known workflow, other branch", rep, o2, true, false);
        assert(o2.ok && o2.workflowReused, `home branch replays: ${o2.message}`);
        assert(server.submissions[1]?.data.lob === "Home" && !server.submissions[1]?.data.vmake, "vehicle step skipped");
      });
    }

    // 8. Validation errors.
    {
      server.reset();
      const { engine, registry } = fresh();
      await check("8. App rejects the phone format: reported as failed, nothing learned", async () => {
        const o = await run(engine, req(server, "e", "create_customer", { ...CUSTOMER, phone: "512-555-0142" }));
        record("08 validation error", "engine: first visit (structured)", rep, o, false, false);
        assert(!o.ok && /error/i.test(o.message), o.message);
        assert(server.submissions.length === 0, "nothing saved");
        assert(registry.all().length === 0, "failed run not remembered");
      });
    }

    // 11. Modal.
    {
      server.reset();
      const { engine } = fresh();
      await check("11. A session-notice dialog pops up mid-fill: dismissed, fill resumes", async () => {
        const o = await run(engine, req(server, "f", "create_customer", CUSTOMER));
        record("11 modal interruption", "engine: first visit (structured)", rep, o, true, false);
        assert(o.ok, o.message);
        assert(server.submissions.length === 1, "saved once");
      });
    }

    // 12. Slow app.
    {
      server.reset();
      const { engine } = fresh();
      await check("12. Slow app (700 ms render, 1.2 s save): waits for the app, not for a timer", async () => {
        const o = await run(engine, req(server, "g", "create_customer", CUSTOMER));
        record("12 slow app", "engine: first visit (structured)", rep, o, true, false);
        assert(o.ok, o.message);
        assert((o.metrics.stages.app_wait ?? 0) > 600, `app wait measured separately (${o.metrics.stages.app_wait})`);
      });
    }

    // 13. Session expired.
    {
      const { engine } = fresh();
      await check("13. Session expired (sign-in page): never types credentials; hands over", async () => {
        const o = await run(engine, req(server, "h", "create_customer", CUSTOMER));
        record("13 session expired", "engine: background (no human)", rep, o, false, false);
        assert(!o.ok && o.metrics.actions === 0, `no actions on a sign-in page: ${o.message}`);
        const { engine: fg } = fresh({ humanAvailable: true, humanTimeoutMs: 5000 });
        let asked = "";
        const o2 = await run(fg, req(server, "h", "create_customer", CUSTOMER), (e, h) => {
          if (e.type === "HumanInterventionRequested") {
            asked = e.reason;
            setTimeout(() => fg.resumeFromHuman(h.id, true), 50);
          }
        });
        record("13 session expired", "engine: foreground (broker signs in)", rep, o2, true, false);
        assert(/sign in/i.test(asked) && o2.ok && o2.path[0] === "human", `handover: ${asked} / ${o2.message}`);
      });
    }

    // 14. Duplicate and superseded requests.
    {
      server.reset();
      const { engine } = fresh();
      await check("14. Same request twice runs once; a newer request supersedes an older one", async () => {
        const r1 = req(server, "a", "create_customer", CUSTOMER);
        const h1 = engine.request(r1, driver);
        const h1b = engine.request(r1, driver);
        assert(h1 === h1b, "same handle for the same request id");
        const o1 = await h1.outcome;
        assert(o1.ok && server.submissions.length === 1, `saved once (${server.submissions.length})`);
        server.reset();
        const old = engine.request(req(server, "a", "create_customer", { ...CUSTOMER, first_name: "Old" }), driver);
        await new Promise((r) => setTimeout(r, 30));
        const newer = engine.request(req(server, "a", "create_customer", { ...CUSTOMER, first_name: "New" }), driver);
        const [oo, on] = await Promise.all([old.outcome, newer.outcome]);
        record("14 duplicate / superseded", "engine: newer request wins", rep, on, true, false);
        assert(oo.state === "cancelled", `older cancelled, was ${oo.state}`);
        assert(on.ok, on.message);
        assert(server.submissions.length === 1 && server.submissions[0].data.first_name === "New", `only the newer one saved: ${JSON.stringify(server.submissions.map((s) => s.data.first_name))}`);
      });
    }

    // 15. Approvals and sensitive fields.
    {
      server.reset();
      const { engine, store } = fresh({ humanAvailable: true, approvalTimeoutMs: 3000 });
      await check("15. Save needs approval (deny → nothing saved, approve → saved); SSN never filled", async () => {
        const deny = await run(engine, req(server, "a", "create_customer", CUSTOMER, { preApproved: false }), (e) => {
          if (e.type === "HumanInterventionRequested" && e.approvalId) setTimeout(() => engine.approve(e.approvalId!, false), 20);
        });
        assert(!deny.ok && server.submissions.length === 0, `denied: ${deny.message}`);
        let summary = "";
        const allow = await run(engine, req(server, "a", "create_customer", CUSTOMER, { preApproved: false }), (e) => {
          if (e.type === "HumanInterventionRequested" && e.approvalId) {
            summary = e.summary ?? "";
            setTimeout(() => engine.approve(e.approvalId!, true), 20);
          }
        });
        record("15 approval + sensitive", "engine: approval granted", rep, allow, true, false);
        assert(allow.ok && (server.submissions.length as number) === 1, `approved: ${allow.message}`);
        assert(/Save Customer/.test(summary), `approval names the button: ${summary}`);
        server.reset();
        const s = await run(engine, req(server, "s", "fill_form", { first_name: "Maria", last_name: "Lopez", ssn: "123-45-6789", phone: "(512) 555-0142" }));
        assert(s.ok, s.message);
        const ssn = (await page.evaluate("document.querySelector('[name=ssn]').value")) as string;
        assert(ssn === "", "SSN left for the broker");
        assert(!JSON.stringify(store.load()).includes("123-45"), "no SSN in the registry");
      });
    }
  }

  await page.close();
  await browser.close();
  await server.close();

  if (BENCH) writeBench();
  console.log(failures.length ? `\n${failures.length} scenario(s) failed` : "\nAll scenarios passed");
  if (failures.length) process.exit(1);
}

function pct(v: number[], p: number) {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

function writeBench() {
  const dir = path.resolve(process.cwd(), "docs/navigation");
  mkdirSync(dir, { recursive: true });
  const env = { node: process.version, platform: `${process.platform}-${process.arch}`, date: new Date().toISOString(), reps: REPS, simulatedModelLatencyMs: SIM_MS };
  writeFileSync(path.join(dir, "benchmark-results.json"), JSON.stringify({ env, rows }, null, 2));
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.scenario}|${r.approach}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const lines = [
    "| Scenario | Approach | Runs ok | P50 ms | P95 ms | Model calls | Actions | App wait P50 ms | Path | Model |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const [k, rs] of groups) {
    const [scenario, approach] = k.split("|");
    const ms = rs.map((r) => r.ms);
    const okText = rs[0].expectedOk ? `${rs.filter((r) => r.ok).length}/${rs.length}` : `${rs.filter((r) => !r.ok).length}/${rs.length} failed as expected`;
    lines.push(
      `| ${scenario} | ${approach} | ${okText} | ${pct(ms, 50)} | ${pct(ms, 95)} | ${rs[0].llmCalls} | ${rs[0].actions} | ${pct(rs.map((r) => r.appWaitMs), 50)} | ${rs[0].path} | ${rs.some((r) => r.simulatedModel) ? "simulated" : "none"} |`,
    );
  }
  writeFileSync(
    path.join(dir, "benchmark-results.md"),
    `# Navigation benchmark results\n\nGenerated by \`npm run bench:nav\` on ${env.date} (${env.platform}, Node ${env.node}, ${REPS} runs each, headless Chromium, local test apps).\n\n` +
      `"simulated" = model latency is a fixed ${SIM_MS} ms stand-in, not a real model. Real-model numbers must be measured separately and must not be compared with these as if they were the same thing.\n\n` +
      lines.join("\n") +
      `\n\nFailed runs are kept: ${rows.filter((r) => r.ok !== r.expectedOk).length} unexpected failure(s) in this run.\n`,
  );
  console.log(`\nWrote ${path.join(dir, "benchmark-results.md")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
