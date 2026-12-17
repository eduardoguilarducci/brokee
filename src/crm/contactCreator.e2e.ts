/**
 * End-to-end check of "new client from a call" (I-21) against two made-up CRMs
 * that don't look alike, in a real browser (Playwright + Chromium):
 *
 *  - "Classic": server-rendered. Clients page has an "Add client" link to a
 *    /clients/new page; labels with "*", a <select> for the line of business, a
 *    date input; the server re-renders the form with an error when a required
 *    value is missing, and redirects to the new record when it's fine.
 *  - "Dialog": single-page app. "+ New contact" opens a role=dialog whose inputs
 *    are wrapped in <label>, marked aria-required, and only update the app's own
 *    state on input events (like React-controlled inputs).
 *
 * Run: npm run test:crm-e2e  (needs the `playwright` package and a Chromium).
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { crmPageScript, type PageCommand } from "./pageAgent";
import type { PageDriver } from "./lookupRunner";
import { createContactInCrm, openNewContactForm } from "./contactCreator";
import { extractHeard } from "./heardFields";
import { applyHeard, canSave, draftFromForm, missingRequired, startingDraft, valuesForCrm } from "./newContact";

type PwPage = {
  evaluate(script: string): Promise<unknown>;
  goto(url: string, opts?: { waitUntil?: string }): Promise<unknown>;
  waitForLoadState(state: string, opts?: { timeout?: number }): Promise<void>;
  url(): string;
};
type PwBrowser = { newPage(): Promise<PwPage>; close(): Promise<void> };
async function launchChromium(): Promise<PwBrowser> {
  const pw = createRequire(import.meta.url)("playwright") as { chromium: { launch(): Promise<PwBrowser> } };
  return pw.chromium.launch();
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const page = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type Client = Record<string, string> & { id: string };
const classicClients: Client[] = [{ id: "1", first: "Andre", last: "Baptiste", phone: "(305) 555-0117", email: "", lob: "Home", zip: "33030", dob: "1957-06-03" }];

function classicForm(values: Record<string, string>, error: string | null): string {
  const v = (k: string) => esc(values[k] || "");
  return page(
    "New client",
    `<nav><a href="/clients">Clients</a></nav><main><h1>New client</h1>
     ${error ? `<div class="form-error" role="alert">${esc(error)}</div>` : ""}
     <form method="post" action="/clients/new">
       <div><label for="f-first">First name *</label><input id="f-first" name="first" value="${v("first")}"></div>
       <div><label for="f-last">Last name *</label><input id="f-last" name="last" value="${v("last")}"></div>
       <div><label for="f-phone">Phone *</label><input id="f-phone" name="phone" type="tel" value="${v("phone")}"></div>
       <div><label for="f-lob">Line of business *</label><select id="f-lob" name="lob"><option value="">Select…</option>${["Auto", "Home", "Health"]
         .map((o) => `<option value="${o.toLowerCase()}"${values.lob === o.toLowerCase() ? " selected" : ""}>${o}</option>`)
         .join("")}</select></div>
       <div><label for="f-zip">ZIP code *</label><input id="f-zip" name="zip" value="${v("zip")}"></div>
       <div><label for="f-dob">Date of birth *</label><input id="f-dob" name="dob" type="date" value="${v("dob")}"></div>
       <div><label for="f-email">Email</label><input id="f-email" name="email" type="email" value="${v("email")}"></div>
       <div><label for="f-street">Street address</label><input id="f-street" name="street" value="${v("street")}"></div>
       <button type="submit">Create client</button> <a href="/clients">Cancel</a>
     </form></main>`,
  );
}

function classic(url: URL, method: string, body: string): { html?: string; redirect?: string } {
  if (url.pathname === "/clients/new") {
    if (method === "POST") {
      const f = Object.fromEntries(new URLSearchParams(body));
      const missing = ["first", "last", "phone", "lob", "zip", "dob"].filter((k) => !f[k]);
      if (missing.length) return { html: classicForm(f, `Please fill in: ${missing.join(", ")}`) };
      const id = String(classicClients.length + 1);
      classicClients.push({ id, ...f } as Client);
      return { redirect: `/clients/${id}` };
    }
    return { html: classicForm({}, null) };
  }
  const m = url.pathname.match(/^\/clients\/(\d+)$/);
  if (m) {
    const c = classicClients.find((x) => x.id === m[1])!;
    return {
      html: page(
        `${c.first} ${c.last}`,
        `<nav><a href="/clients">Clients</a></nav><main><h1>${esc(c.first)} ${esc(c.last)}</h1><dl>
         <dt>Phone</dt><dd>${esc(c.phone)}</dd><dt>Email</dt><dd>${esc(c.email || "—")}</dd><dt>Line of business</dt><dd>${esc(c.lob)}</dd>
         <dt>ZIP</dt><dd>${esc(c.zip)}</dd><dt>Date of birth</dt><dd>${esc(c.dob)}</dd></dl></main>`,
      ),
    };
  }
  if (url.pathname === "/clients") {
    return {
      html: page(
        "Clients",
        `<header>Acme Agency</header><main><h1>Clients</h1><a href="/clients/new">Add client</a>
         <form action="/clients"><input name="q" placeholder="Find a client"></form>
         <table>${classicClients.map((c) => `<tr><td><a href="/clients/${c.id}">${esc(c.last)}, ${esc(c.first)}</a></td><td>${esc(c.phone)}</td></tr>`).join("")}</table></main>`,
      ),
    };
  }
  return { html: page("Home", `<main><h1>Welcome</h1><p>Your agency workspace. Use the menu to get started.</p><nav><a href="/clients">Clients</a></nav></main>`) };
}

const DIALOG = page(
  "Dialog CRM",
  `<div id="app"></div><script>
  const people = [{ id: "1", name: "Carmen Delgado", phone: "305-555-0104", email: "c@example.com", type: "Auto" }];
  let draft = {};
  function list() {
    document.getElementById('app').innerHTML = '<div class="bar"><input type="search" placeholder="Search people"><button id="new">+ New contact</button></div><div id="rows">' +
      people.map(p => '<div role="row">'+p.name+' · '+p.phone+'</div>').join('') + '</div>';
    document.getElementById('new').onclick = openDialog;
  }
  function openDialog() {
    draft = {};
    const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.id = 'dlg';
    d.innerHTML = '<h2>New contact</h2>' +
      '<label>Full name <input data-k="name" aria-required="true"></label>' +
      '<label>Mobile <input data-k="phone" aria-required="true"></label>' +
      '<label>E-mail <input data-k="email" type="email" aria-required="true"></label>' +
      '<label>Type <select data-k="type" aria-required="true"><option value="">Choose…</option><option>Auto</option><option>Home</option></select></label>' +
      '<label>Notes <textarea data-k="notes"></textarea></label>' +
      '<div class="err" id="err"></div><button id="cancel">Cancel</button><button id="save">Save</button>';
    document.body.appendChild(d);
    d.querySelectorAll('[data-k]').forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { draft[el.dataset.k] = el.value; }));
    document.getElementById('save').onclick = () => {
      if (!draft.name || !draft.phone || !draft.email || !draft.type) { document.getElementById('err').textContent = 'Required fields are missing'; return; }
      const id = String(people.length + 1); people.push({ id, ...draft }); d.remove(); location.hash = '#/p/' + id;
    };
    document.getElementById('cancel').onclick = () => d.remove();
  }
  function show(id) {
    const p = people.find(x => x.id === id);
    document.getElementById('app').innerHTML = '<h2>'+p.name+'</h2><div><span class="field-label">Mobile</span><span>'+p.phone+'</span></div><div><span class="field-label">Email</span><span>'+p.email+'</span></div><div><span class="field-label">Type</span><span>'+p.type+'</span></div>';
  }
  function route() { const m = location.hash.match(/p\\/(\\d+)/); if (m) show(m[1]); else list(); }
  window.addEventListener('hashchange', route); route();
  </script>`,
);

const CALL = [
  ["TX", "Hi, this is Sam from Oak Street Insurance. You asked for an auto quote on our website?"],
  ["RX", "Yes, hi! This is Jordan Reed."],
  ["TX", "Thanks for reaching out, Jordan. What would you like to insure?"],
  ["RX", "My car. I just moved to Austin, so I need new auto coverage."],
  ["TX", "Welcome to Austin! What's the ZIP code at the new place?"],
  ["RX", "It's seven eight seven zero four."],
  ["TX", "And your date of birth, for the quote?"],
  ["RX", "May fourteenth, nineteen ninety."],
  ["TX", "One last thing: what's the best email to send the quote to?"],
  ["RX", "Jordan dot Reed at example dot com."],
].map(([direction, text]) => ({ direction, text }));

async function main() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://x");
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "text/html");
      if (url.pathname.startsWith("/dialog")) return res.end(DIALOG);
      const out = classic(url, req.method || "GET", body);
      if (out.redirect) {
        res.statusCode = 303;
        res.setHeader("location", out.redirect);
        return res.end();
      }
      res.end(out.html);
    });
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
    // ——— Classic: read the form, nothing typed yet ———
    await driver.load(`${origin}/`);
    const form = await openNewContactForm(driver, `${origin}/`);
    assert(form.status === "ok", `classic form: ${JSON.stringify(form)}`);
    const req = form.fields.filter((f) => f.required).map((f) => f.label);
    assert(JSON.stringify(req) === JSON.stringify(["First name", "Last name", "Phone", "Line of business", "ZIP code", "Date of birth"]), `required from the form: ${req}`);
    assert(form.fields.find((f) => f.label === "Line of business")?.options.join(",") === "Auto,Home,Health", "select options");
    const untouched = (await driver.run({ op: "readForm" })) as { fields: Array<{ value: string }> };
    assert(untouched.fields.every((f) => !f.value), "reading the form types nothing");
    results.push(`classic: New contact form read in ${form.ms} ms, ${req.length} required fields`);

    // The call fills the draft.
    let draft = draftFromForm(startingDraft("c1", "+15125550199"), form, "(512) 555-0199");
    for (let n = 1; n <= CALL.length; n++) draft = applyHeard(draft, extractHeard(CALL.slice(0, n), draft.fields), `00:0${n}`);
    assert(canSave(draft), `classic draft complete: missing ${missingRequired(draft).map((f) => f.label)}`);
    assert(!draft.fields.find((f) => f.label === "Street address")?.value, "street left blank");

    // Broker pressed Save.
    const created = await createContactInCrm(driver, { baseUrl: `${origin}/`, values: valuesForCrm(draft), name: "Jordan Reed" });
    assert(created.status === "created", `classic create: ${JSON.stringify(created)}`);
    assert(created.record.name === "Jordan Reed", `classic record name: ${created.record.name}`);
    const saved = classicClients[classicClients.length - 1];
    assert(saved.dob === "1990-05-14" && saved.lob === "auto" && saved.zip === "78704" && saved.email === "jordan.reed@example.com" && !saved.street, `classic stored: ${JSON.stringify(saved)}`);
    results.push(`classic: created ${created.record.name} in ${created.ms} ms (${created.record.url.replace(origin, "")})`);

    // A rejected save is reported, not hidden.
    await openNewContactForm(driver, `${origin}/`);
    const rejected = await createContactInCrm(driver, {
      baseUrl: `${origin}/`,
      values: [{ selector: "#f-first", value: "Only", kind: "text" }],
      name: "Only",
    });
    assert(rejected.status === "rejected" && rejected.errors.some((e) => /fill in/.test(e)), `classic rejected: ${JSON.stringify(rejected)}`);
    results.push(`classic: missing values → rejected ("${rejected.status === "rejected" ? rejected.errors[0] : ""}")`);

    // ——— Dialog SPA ———
    await driver.load(`${origin}/dialog`);
    const dform = await openNewContactForm(driver, `${origin}/dialog`);
    assert(dform.status === "ok", `dialog form: ${JSON.stringify(dform)}`);
    const dreq = dform.fields.filter((f) => f.required).map((f) => f.label);
    assert(JSON.stringify(dreq) === JSON.stringify(["Full name", "Mobile", "E-mail", "Type"]), `dialog required: ${dreq}`);
    let d2 = draftFromForm(startingDraft("c2", "+15125550199"), dform, "(512) 555-0199");
    d2 = applyHeard(d2, extractHeard(CALL, d2.fields), "00:10");
    assert(canSave(d2), `dialog draft complete: missing ${missingRequired(d2).map((f) => f.label)}`);
    assert(!d2.fields.find((f) => f.label === "Notes")?.value, "notes left blank");
    const dcreated = await createContactInCrm(driver, { baseUrl: `${origin}/dialog`, values: valuesForCrm(d2), name: "Jordan Reed" });
    assert(dcreated.status === "created" && dcreated.record.name === "Jordan Reed", `dialog create: ${JSON.stringify(dcreated)}`);
    assert(dcreated.record.email === "jordan.reed@example.com", `dialog email via app state: ${dcreated.record.email}`);
    results.push(`dialog: form read in ${dform.ms} ms, created ${dcreated.record.name} in ${dcreated.ms} ms`);
  } finally {
    await browser.close();
    server.close();
  }
  for (const line of results) console.log(`  ${line}`);
  console.log("contactCreator.e2e.ts OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
