import assert from "node:assert/strict";
import { parseAmorSkill, parseLesson, parseTraceManifest } from "../lessons/schema";
import { substituteSkillTokens, unresolvedTokens } from "../lessons/skillMarkdown";
import { RunGuard } from "./guard";
import { applyNames, buildLearnedLesson, skipEmptyInputs, nameWorkflows, namingPayload } from "./learned";
import { generalizePlaces, mineWorkflows } from "./miner";
import { sampleWork } from "./sampleWork";
import type { WatchEvent } from "./types";
import { canonicalValue, DEFAULT_PRIVATE_APPS, isConsequentialLabel, isPrivateContext, placeFromUrl, shapeOf } from "./values";

// ——— values ———
assert.equal(shapeOf("305-555-0142"), "phone");
assert.equal(shapeOf("04/12/1988"), "date");
assert.equal(shapeOf("ana@mail.example"), "email");
assert.equal(shapeOf("33101"), "zip");
assert.equal(shapeOf("Maria Gonzalez"), "name");
assert.equal(canonicalValue("(305) 555-0142"), canonicalValue("+1 305 555 0142"));
assert.equal(placeFromUrl("https://crm.example/contacts/48213?q=maria#top"), "crm.example/contacts/:id");
assert.equal(placeFromUrl("https://crm.example/#/contacts/9f1c?x=1"), "crm.example/contacts/:id");
assert.equal(placeFromUrl("file:///Users/me/secret.html"), undefined);

for (const label of ["Save", "Save quote", "Send", "Delete contact", "Bind policy", "Submit application", "Pay now"]) {
  assert.ok(isConsequentialLabel(label), label);
}
for (const label of ["Search", "New quote", "Get rates", "Next", "Full name", "Payments", "Sign in", undefined]) {
  assert.ok(!isConsequentialLabel(label), String(label));
}

const priv = [...DEFAULT_PRIVATE_APPS, "mybank.example"];
assert.ok(isPrivateContext({ app: "1Password 8" }, priv));
assert.ok(isPrivateContext({ app: "Google Chrome", window: "New Incognito Tab" }, priv));
assert.ok(isPrivateContext({ app: "Google Chrome", place: "www.mybank.example/login" }, priv));
assert.ok(isPrivateContext({ app: "Amor" }, []), "Amor never records itself");
assert.ok(isPrivateContext({ app: "" }, []), "unknown app is private");
assert.ok(!isPrivateContext({ app: "Google Chrome", place: "crm.example/contacts" }, priv));

// ——— finding repeated work in three simulated days ———
for (const seed of [7, 21, 99, 1234]) {
  const { events, quotes, statements, customers } = sampleWork(seed);
  const t0 = performance.now();
  const found = mineWorkflows(events);
  const ms = performance.now() - t0;
  const quote = found.find((w) => w.steps.some((s) => s.label === "Save quote"));
  const statement = found.find((w) => w.steps.some((s) => s.label === "Download CSV"));
  assert.ok(quote, `seed ${seed}: the quote task is found`);
  assert.ok(statement, `seed ${seed}: the statement task is found`);
  console.log(`seed ${seed}: ${events.length} actions, ${ms.toFixed(0)} ms; quote ${quote.runs}/${quotes} (${quote.steps.length} steps), statement ${statement.runs}/${statements} (${statement.steps.length} steps), ${found.length - 2} other`);
  assert.ok(quote.runs >= quotes * 0.8 && quote.runs <= quotes, `quote runs ${quote.runs} of ${quotes}`);
  assert.ok(statement.runs >= statements * 0.8 && statement.runs <= statements, `statement runs ${statement.runs} of ${statements}`);
  assert.equal(found.length, 2, "chat, mail and news are not reported as tasks");
  assert.equal(quote.days, 3);

  assert.equal(quote.steps.at(-1)!.label, "Save quote", "what came after the task is not part of it");
  const email = quote.steps.find((s) => s.label === "Email");
  assert.ok(email && email.seenIn > 0.4 && email.seenIn < 0.95, "a field filled only sometimes is kept, and marked so");

  const label = (l: string) => quote.steps.find((s) => s.kind === "type" && s.label === l)!;
  assert.equal(label("Search").paramId, label("Phone").paramId, "the phone typed twice is one input");
  assert.equal(quote.params.find((p) => p.id === label("Agency code").paramId)?.alwaysSame, true);
  assert.equal(quote.params.find((p) => p.id === label("Phone").paramId)?.alwaysSame, false);
  const row = quote.steps.find((s) => s.role === "AXLink")!;
  assert.ok(row.paramId && !row.label, "the customer that was clicked is an input, not a fixed label");

  // No customer reaches the model or the saved workflow.
  const saved = buildLearnedLesson(quote, { lessonId: "learned-x", title: "Quote", now: 1 });
  const out = namingPayload(found) + JSON.stringify(saved);
  for (const c of customers) assert.ok(!out.includes(c), `leaked ${c}`);
}

// ——— no false alarms ———
assert.deepEqual(mineWorkflows([]), []);
{
  const base = new Date(2026, 11, 14, 9).getTime();
  const once: WatchEvent[] = Array.from({ length: 300 }, (_, i) => ({ at: base + i * 4000, kind: "click", app: "Mail", role: "AXButton", label: `Button ${i}` }));
  assert.deepEqual(mineWorkflows(once), [], "nothing repeated, nothing reported");
  const same: WatchEvent[] = Array.from({ length: 300 }, (_, i) => ({ at: base + i * 4000, kind: "click", app: "Mail", role: "AXButton", label: i % 2 ? "Next" : "Mark read" }));
  assert.deepEqual(mineWorkflows(same), [], "a two-button rhythm is not a task");
}

// Record names in addresses are blanked; real pages are kept.
{
  const at = (place: string, i: number): WatchEvent => ({ at: i, kind: "click", app: "Chrome", place, label: "x" });
  const names = ["maria-g", "james-s", "ana-b", "omar-r", "luis-c", "emily-y", "karen-m", "susan-w", "david-p"];
  const out = generalizePlaces([...names.map((n, i) => at(`crm.example/people/${n}/notes`, i)), at("crm.example/reports", 20)]);
  assert.ok(out.slice(0, 9).every((e) => e.place === "crm.example/people/:id/notes"));
  assert.equal(out[9]!.place, "crm.example/reports");
}

// ——— a saved workflow stops before the save ———
{
  const quote = mineWorkflows(sampleWork(7).events).find((w) => w.steps.some((s) => s.label === "Save quote"))!;
  const saved = buildLearnedLesson(quote, { lessonId: "learned-1", title: "Start an auto quote", now: 1_700_000_000_000 });
  parseLesson(saved.lesson);
  parseAmorSkill(saved.skill);
  parseTraceManifest(saved.trace);
  assert.match(saved.skillMarkdown, /STOP\. Do not click “Save quote”/);
  assert.doesNotMatch(saved.skillMarkdown, /click “Save quote”\n/);
  assert.match(saved.skillMarkdown, /\{\{item_to_pick\}\}/);
  assert.deepEqual(unresolvedTokens(saved.skillMarkdown, saved.lesson.params), []);
  const filled = substituteSkillTokens(saved.skillMarkdown, Object.fromEntries(saved.lesson.params.map((p) => [p.id, "X"])));
  assert.doesNotMatch(filled, /\{\{/);
  const partly = skipEmptyInputs(substituteSkillTokens(saved.skillMarkdown, { phone: "305", item_to_pick: "Ana" }));
  assert.doesNotMatch(partly, /into “Email”|\{\{/);
  assert.match(partly, /Type 305 into “Phone”/);
}

// Secrets are never an input Amor asks for or replays.
{
  const base = new Date(2026, 11, 14, 9).getTime();
  const login: WatchEvent[] = [0, 1, 2, 3].flatMap((n) => {
    const t = base + n * 20 * 60_000;
    const e = (i: number, x: Partial<WatchEvent>): WatchEvent => ({ at: t + i * 2000, kind: "click", app: "Portal", role: "AXButton", ...x });
    return [e(0, { label: "Sign in" }), e(1, { kind: "type", role: "AXTextField", label: "Password", secret: true }), e(2, { label: "Continue" }), e(3, { label: "Inbox" }), e(4, { label: "Reports" })];
  });
  const w = mineWorkflows(login)[0]!;
  assert.equal(w.params[0]!.secret, true);
  const saved = buildLearnedLesson(w, { lessonId: "learned-2", title: "t", now: 1 });
  assert.equal(saved.lesson.params.length, 0);
  assert.match(saved.skillMarkdown, /never replay plaintext/);
}

// ——— the model may only name things ———
{
  const found = mineWorkflows(sampleWork(7).events);
  const w = found[0]!;
  const named = applyNames(found, JSON.stringify({ tasks: [{ id: w.id, title: "Start a quote", description: "d", inputs: { [w.params[0]!.id]: "Customer phone" }, work: true, steps: [] }, { id: "wf-99", title: "Invented" }] }));
  assert.equal(named.length, found.length);
  assert.equal(named[0]!.title, "Start a quote");
  assert.equal(named[0]!.params[0]!.name, "Customer phone");
  assert.deepEqual(named[0]!.steps, w.steps);
  assert.deepEqual(applyNames(found, "sorry"), found);
  const failed = await nameWorkflows(found, { preset: "openai", model: "m", baseURL: "https://x.example", apiKey: "k" }, { fetchImpl: (async () => new Response("no", { status: 500 })) as typeof fetch });
  assert.deepEqual(failed.workflows, found);
  assert.match(failed.note ?? "", /could not name/);
}

// ——— a double-click is one step, not a click and a double-click ———
{
  const day: WatchEvent[] = [];
  for (let run = 0; run < 4; run++) {
    const t = run * 60_000;
    const on = (kind: WatchEvent["kind"], label: string, at: number) => day.push({ at: t + at, kind, app: "CRM", role: "AXButton", label });
    on("click", "Contacts", 0);
    on("click", "Open file", 2000);
    on("double", "Open file", 2200);
    on("click", "Quotes", 4000);
    on("click", "New quote", 6000);
  }
  const [task] = mineWorkflows(day);
  assert.deepEqual(task?.steps.map((s) => `${s.kind} ${s.label}`), ["click Contacts", "double Open file", "click Quotes", "click New quote"]);
}

// ——— the guard refuses what the skill text only asks for ———
{
  const g = new RunGuard(false);
  const act = (action: Record<string, unknown>, tool = "amor_desktop__act") => g.check(tool, { revision: 1, action });
  assert.match(act({ type: "click", ref: "e1" }) ?? "", /fresh snapshot/);
  g.saw("amor_desktop__snapshot", JSON.stringify({ tree: [{ ref: "e1", name: "Save quote" }, { ref: "e2", name: "Get rates" }, { ref: "e3", name: "", children: [{ ref: "e4", name: "Submit" }] }] }));
  assert.match(act({ type: "click", ref: "e1" }) ?? "", /Save quote/);
  assert.equal(act({ type: "click", ref: "e2" }), null);
  assert.match(act({ type: "click", ref: "e3" }) ?? "", /Submit/, "an unnamed wrapper around Submit is still Submit");
  assert.ok(act({ type: "click_xy", x: 1, y: 1 }));
  assert.ok(act({ type: "press", keys: "return" }));
  assert.ok(act({ type: "press", keys: "cmd+s" }));
  assert.ok(act({ type: "press", keys: "alt+s" }), "sends in Outlook for Windows");
  assert.ok(act({ type: "type", ref: "e2", text: "x", submit: true }));
  assert.equal(act({ type: "type", ref: "e2", text: "x" }), null);
  assert.match(act({ type: "click", ref: "e2" }, "openbot_browser__act") ?? "", /fresh snapshot/, "surfaces don't share refs");
  g.saw("openbot_browser__snapshot", JSON.stringify({ text: "- [b1] button \"Next\"\n- [b2] button \"Send\"" }));
  assert.equal(act({ type: "click", ref: "b1" }, "openbot_browser__act"), null);
  assert.match(act({ type: "click", ref: "b2" }, "openbot_browser__act") ?? "", /Send/);
  assert.equal(new RunGuard(true).check("amor_desktop__act", { action: { type: "press", keys: "return" } }), null);
}

console.log("watch tests ok");
