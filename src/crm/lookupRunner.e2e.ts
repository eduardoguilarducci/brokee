/**
 * End-to-end check of the CRM-agnostic lookup against three different made-up
 * CRMs, in a real browser (Playwright + Chromium). None of them looks like the
 * others, and none is BayDesk:
 *
 *  - "Classic": server-rendered, search runs on Enter (form GET), results table
 *    with links, number stored as (305) 555-0117, record uses <dl>.
 *  - "Grid": single-page app, search-as-you-type with a 300 ms debounce that only
 *    matches names, rows are clickable <div role="row">, record uses label/value spans.
 *  - "Locked": a sign-in page.
 *
 * Run: npm run test:crm-e2e  (needs the `playwright` package and a Chromium).
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { crmPageScript, type PageCommand } from "./pageAgent";
import { findCallerInCrm, type LookupResult, type PageDriver } from "./lookupRunner";
import { findCustomerHandler, type FindCustomerContext } from "./recipeWorkflow";
import { NavigationEngine } from "../navigation/engine";
import type { NavDriver } from "../navigation/observation";
import { navPageScript } from "../navigation/pageRuntime";
import { MemoryStore, WorkflowRegistry } from "../navigation/registry";

type PwPage = {
  evaluate(script: string): Promise<unknown>;
  goto(url: string, opts?: { waitUntil?: string }): Promise<unknown>;
  waitForLoadState(state: string, opts?: { timeout?: number }): Promise<void>;
  url(): string;
};
type PwBrowser = { newPage(): Promise<PwPage>; close(): Promise<void> };
/** Playwright isn't an app dependency: resolved at run time (NODE_PATH or a local install). */
async function launchChromium(): Promise<PwBrowser> {
  // require() (unlike import()) also looks in NODE_PATH, e.g. a global install.
  const pw = createRequire(import.meta.url)("playwright") as { chromium: { launch(): Promise<PwBrowser> } };
  return pw.chromium.launch();
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const PEOPLE = [
  { id: "101", first: "Andre", last: "Baptiste", phone: "3055550117", dob: "06/03/1957", email: "andre.b@example.com" },
  { id: "102", first: "Carmen", last: "Delgado", phone: "3055550104", dob: "02/11/1975", email: "carmen@example.com" },
  { id: "103", first: "Maria", last: "Lopez", phone: "5125550142", dob: "03/09/1981", email: "maria.lopez@example.com" },
  { id: "104", first: "Carlos", last: "Lopez", phone: "5125550142", dob: "07/02/1979", email: "carlos@example.com" },
];
const paren = (d: string) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
const page = (title: string, body: string) =>
  `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;

function classic(url: URL): string {
  if (url.pathname.startsWith("/clients/")) {
    const p = PEOPLE.find((x) => url.pathname.endsWith(`/${x.id}`))!;
    return page(
      `${p.first} ${p.last}`,
      `<nav><a href="/clients">Clients</a></nav><main><h1>${p.first} ${p.last}</h1>
       <dl><dt>Phone</dt><dd>${paren(p.phone)}</dd><dt>Date of birth</dt><dd>${p.dob}</dd>
       <dt>Address</dt><dd>12 Main St, Austin, TX</dd></dl></main>`,
    );
  }
  if (url.pathname === "/clients") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const qd = q.replace(/\D/g, "");
    const hits = q
      ? PEOPLE.filter(
          (p) =>
            (qd.length >= 7 && p.phone.includes(qd)) ||
            `${p.first} ${p.last}`.toLowerCase().includes(q) ||
            p.email.includes(q) ||
            `${p.last}, ${p.first}`.toLowerCase().includes(q),
        )
      : [];
    return page(
      "Clients",
      `<header>Acme Agency</header><main><form action="/clients" method="get">
       <label for="q">Find a client</label><input id="q" name="q" type="text" value="${q}"></form>
       ${q ? (hits.length ? `<table><tr><th>Client</th><th>Phone</th><th>Email</th></tr>${hits
         .map((p) => `<tr><td><a href="/clients/${p.id}">${p.last}, ${p.first}</a></td><td>${paren(p.phone)}</td><td>${p.email}</td></tr>`)
         .join("")}</table>` : "<p>No results found.</p>") : ""}</main>`,
    );
  }
  return page("Home", `<main><h1>Welcome</h1><p>Use the menu to get started with your agency workspace.</p><nav><a href="/clients">Clients</a></nav></main>`);
}

const GRID = page(
  "Grid CRM",
  `<div id="app"></div><script>
  const people = ${JSON.stringify(PEOPLE)};
  const fmt = d => d.slice(0,3)+'-'+d.slice(3,6)+'-'+d.slice(6);
  function list() {
    document.getElementById('app').innerHTML = '<div class="toolbar"><input type="search" placeholder="Search people"></div><div role="grid" id="g"></div>';
    const input = document.querySelector('input'); let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => render(input.value), 300); });
    render('');
  }
  function render(q) {
    q = q.toLowerCase();
    const hits = people.filter(p => !q || (p.first+' '+p.last).toLowerCase().includes(q));
    document.getElementById('g').innerHTML = hits.map(p =>
      '<div role="row" data-id="'+p.id+'" style="cursor:pointer;padding:4px"><span class="name">'+p.first+' '+p.last+'</span> <span>'+fmt(p.phone)+'</span></div>').join('');
    document.querySelectorAll('[role=row]').forEach(r => r.addEventListener('click', () => { location.hash = '#/person/'+r.dataset.id; }));
  }
  function show(id) {
    const p = people.find(x => x.id === id);
    document.getElementById('app').innerHTML = '<h2>'+p.first+' '+p.last+'</h2><div><span class="field-label">Mobile</span><span>'+fmt(p.phone)+'</span></div><div><span class="field-label">DOB</span><span>'+p.dob+'</span></div>';
  }
  function route() { const m = location.hash.match(/person\\/(\\d+)/); if (m) show(m[1]); else list(); }
  window.addEventListener('hashchange', route); route();
  </script>`,
);

// Like BayDesk: a header search whose dropdown sits over a table that already lists
// everyone, so one person shows up twice; dropdown results open on mousedown only.
const DESK = page(
  "Desk CRM",
  `<div id="app"></div><script>
  const people = ${JSON.stringify(PEOPLE)};
  const fmt = d => d.slice(0,3)+'-'+d.slice(3,6)+'-'+d.slice(6);
  function list() {
    document.getElementById('app').innerHTML =
      '<header><input aria-label="Search contacts, policies and tasks" placeholder="Search contacts, policy #, tasks…"><div id="dd"></div></header>' +
      '<table><tbody>' + people.map(p => '<tr style="cursor:pointer" data-id="'+p.id+'"><td><span class="font-medium">'+p.first+' '+p.last+'</span></td><td>Customer</td><td>'+fmt(p.phone)+'</td><td>'+p.email+'</td></tr>').join('') + '</tbody></table>';
    const input = document.querySelector('header input');
    input.addEventListener('input', () => {
      const q = input.value.toLowerCase();
      const hits = q.length < 2 ? [] : people.filter(p => (p.first+' '+p.last).toLowerCase().includes(q) || fmt(p.phone).includes(q) || p.email.includes(q));
      document.getElementById('dd').innerHTML = hits.map(p => '<button type="button" data-id="'+p.id+'"><span class="font-medium">'+p.first+' '+p.last+'</span><span>Customer · '+fmt(p.phone)+'</span></button>').join('');
      document.querySelectorAll('#dd button').forEach(b => b.addEventListener('mousedown', () => { location.hash = '#/contacts/'+b.dataset.id; }));
    });
    document.querySelectorAll('tr[data-id]').forEach(r => r.addEventListener('click', () => { location.hash = '#/contacts/'+r.dataset.id; }));
  }
  function show(id) {
    const p = people.find(x => x.id === id);
    document.getElementById('app').innerHTML = '<h1>'+p.first+' '+p.last+'</h1><dl><dt>Phone</dt><dd>'+fmt(p.phone)+'</dd><dt>Email</dt><dd>'+p.email+'</dd></dl>';
  }
  function route() { const m = location.hash.match(/contacts\\/(\\d+)/); if (m) show(m[1]); else list(); }
  window.addEventListener('hashchange', route); route();
  </script>`,
);

const LOCKED = page("Sign in", `<main><h1>Sign in</h1><form><input type="email" placeholder="Email"><input type="password"></form></main>`);

async function main() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://x");
    res.setHeader("content-type", "text/html");
    if (url.pathname.startsWith("/grid")) return res.end(GRID);
    if (url.pathname.startsWith("/locked")) return res.end(LOCKED);
    if (url.pathname.startsWith("/desk")) return res.end(DESK);
    return res.end(classic(url));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await launchChromium();
  const pg = await browser.newPage();
  const driver: PageDriver = {
    run: async (cmd: PageCommand) => {
      try {
        return await pg.evaluate(crmPageScript(cmd));
      } catch (err) {
        if (!/context was destroyed|navigation/i.test(String(err))) throw err;
        await pg.waitForLoadState("load");
        return pg.evaluate(crmPageScript(cmd));
      }
    },
    load: async (url) => {
      await pg.goto(url, { waitUntil: "load" });
    },
    waitForLoad: async (ms = 3000) => {
      await pg.waitForLoadState("load", { timeout: ms }).catch(() => undefined);
    },
    currentUrl: () => pg.url(),
  };
  const results: string[] = [];
  try {
    // Classic: number search needs Enter; the CRM matches digits; results are links.
    let r = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+13055550117" } });
    assert(r.status === "found", `classic phone: ${JSON.stringify(r)}`);
    assert(r.record.name === "Andre Baptiste", `classic name: ${r.record.name}`);
    assert(r.record.dateOfBirth === "06/03/1957", "classic dob from <dl>");
    assert(r.recipe?.inputSelector, "classic recipe saved");
    results.push(`classic phone → ${r.record.name} in ${r.totalMs} ms (query "${r.query}")`);

    // Replay with the recipe: the winning spelling goes first.
    const replay = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+13055550104" }, recipe: r.recipe });
    assert(replay.status === "found" && replay.record.name === "Carmen Delgado", "classic replay");
    results.push(`classic replay → ${replay.record.name} in ${replay.totalMs} ms`);

    // Household phone → two people; the heard first name picks one.
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+15125550142" } });
    assert(r.status === "ambiguous" && r.candidates.length === 2, `household: ${r.status}`);
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+15125550142", firstName: "Carlos" } });
    assert(r.status === "found" && r.record.name === "Carlos Lopez", "household resolved by name");
    results.push(`classic shared phone → ambiguous, then "Carlos" → ${r.record.name}`);

    // Watch mode (broker sees the CRM): types visibly, same answer, a little slower.
    {
      const w = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+13055550117" }, watch: () => true });
      assert(w.status === "found" && w.record.name === "Andre Baptiste", `watch mode: ${w.status}`);
      const g = await findCallerInCrm(driver, { baseUrl: `${origin}/grid`, who: { phone: "+19995550000", firstName: "Andre", lastName: "Baptiste" }, watch: () => true });
      assert(g.status === "found", `watch mode grid: ${g.status}`);
      results.push(`watch mode → ${w.record.name} in ${w.totalMs} ms; grid by name in ${g.totalMs} ms`);
    }

    // Not found by phone; the transcript misspelled the name ("Andrea Batiste").
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+13055559999", firstName: "Andrea", lastName: "Batiste" }, skipPhone: true });
    assert(r.status === "found" && r.record.name === "Andre Baptiste", `misspelled name: ${r.status}`);
    results.push(`classic misspelled name "Andrea Batiste" → ${r.record.name} in ${r.totalMs} ms (query "${r.query}")`);

    // Not found by phone or name; the email finds them.
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+13055559999", firstName: "Andy", lastName: "Smith", email: "carmen@example.com" }, skipPhone: true });
    assert(r.status === "found" && r.record.name === "Carmen Delgado", `email: ${r.status}`);
    results.push(`classic by email → ${r.record.name} in ${r.totalMs} ms`);

    // A new person: a similar first name must not match someone else.
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+13055559999", firstName: "Andrea", lastName: "Smith" } });
    assert(r.status === "not_found", `new person stays not_found: ${r.status}`);
    results.push(`classic new person "Andrea Smith" → not_found in ${r.totalMs} ms`);

    // Dropdown over a full table: the same person twice is one match (exact and misspelled name).
    for (const who of [
      { phone: "+13055559999", firstName: "Andre", lastName: "Baptiste" },
      { phone: "+13055559999", firstName: "Andrea", lastName: "Batiste" },
    ]) {
      r = await findCallerInCrm(driver, { baseUrl: `${origin}/desk`, who, skipPhone: true });
      assert(r.status === "found" && r.record.name === "Andre Baptiste", `desk ${who.firstName}: ${r.status} ${JSON.stringify((r as { candidates?: unknown }).candidates ?? "")}`);
      results.push(`desk (dropdown over table) "${who.firstName} ${who.lastName}" → ${r.record.name} in ${r.totalMs} ms`);
    }
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/desk`, who: { phone: "+13055550104" } });
    assert(r.status === "found" && r.record.name === "Carmen Delgado", `desk phone: ${r.status}`);
    results.push(`desk phone → ${r.record.name} in ${r.totalMs} ms`);

    // Unknown number, no name.
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/`, who: { phone: "+13055559999" } });
    assert(r.status === "not_found", `classic not found: ${r.status}`);
    results.push(`classic unknown number → not_found after ${r.totalMs} ms`);

    // Grid: search only matches names, so the phone fails and the name finds them.
    r = await findCallerInCrm(driver, {
      baseUrl: `${origin}/grid`,
      who: { phone: "+19995550000", firstName: "Andre", lastName: "Baptiste" },
    });
    assert(r.status === "found", `grid name: ${r.status}`);
    assert(r.record.name === "Andre Baptiste", `grid name: ${r.record.name}`);
    assert(r.record.phone === "305-555-0117", `grid phone field: ${r.record.phone}`);
    results.push(`grid by name → ${r.record.name} in ${r.totalMs} ms`);

    // Grid, phone only: the visible list shows the number, so the row is found without the CRM search.
    await driver.load(`${origin}/grid`);
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/grid`, who: { phone: "+13055550104" } });
    assert(r.status === "found" && r.record.name === "Carmen Delgado", `grid phone in list: ${r.status}`);
    results.push(`grid phone from the visible list → ${r.record.name} in ${r.totalMs} ms`);

    // Locked: sign-in page is reported, never typed into.
    r = await findCallerInCrm(driver, { baseUrl: `${origin}/locked`, who: { phone: "+13055550117" } });
    assert(r.status === "signed_out", `locked: ${r.status}`);
    results.push("sign-in page → signed_out");

    // Through the navigation engine: the first lookup learns the CRM's search as a
    // workflow (no customer values stored); the next one replays it.
    {
      const registryStore = new MemoryStore();
      const registry = new WorkflowRegistry(registryStore);
      const contexts = new Map<string, FindCustomerContext>();
      const engine = new NavigationEngine({
        registry,
        handlers: {
          find_customer: findCustomerHandler({
            pageDriver: () => driver,
            baseUrl: () => `${origin}/`,
            fallbackRecipe: () => null,
            context: (id) => contexts.get(id) ?? null,
          }),
        },
      });
      const navDriver: NavDriver = { exec: (cmd) => pg.evaluate(navPageScript(cmd)), load: driver.load, waitForLoad: driver.waitForLoad, currentUrl: driver.currentUrl };
      const viaEngine = async (id: string, phone: string) => {
        let result: LookupResult | null = null;
        contexts.set(id, { who: { phone }, openRecord: true, isCancelled: () => false, onResult: (r) => (result = r) });
        const o = await engine.request({ id, source: "call", objective: "find_customer", inputs: { phone }, target: { url: `${origin}/` }, scope: { orgId: "o", userId: "u" } }, navDriver).outcome;
        return { o, result: result as LookupResult | null };
      };
      await driver.load(`${origin}/`);
      const first = await viaEngine("e1", "+13055550117");
      assert(first.o.ok && first.result?.status === "found" && first.o.path[0] === "structured", `engine first: ${first.o.message} ${first.o.path}`);
      assert(registry.all().length === 1, "learned one workflow");
      const second = await viaEngine("e2", "+13055550104");
      assert(second.o.ok && second.o.workflowReused && second.o.path[0] === "known_workflow" && second.o.metrics.llmCalls === 0, `engine replay: ${second.o.message} ${second.o.path} reused=${second.o.workflowReused}`);
      assert(second.result?.status === "found" && second.result.record.name === "Carmen Delgado", "replay found the right person");
      const json = JSON.stringify(registryStore.load());
      assert(!/555-?01|5550117|5550104|Andre|Carmen|Baptiste|Delgado/.test(json), `workflow has no phone numbers or names: ${json}`);
      results.push(`engine: learned the search in ${first.o.metrics.totalMs} ms, replayed in ${second.o.metrics.totalMs} ms (0 model calls)`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  for (const line of results) console.log(`  ${line}`);
  console.log("lookupRunner.e2e.ts OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
