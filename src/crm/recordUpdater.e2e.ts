/**
 * End-to-end check of "save the call back into the CRM" against two made-up
 * CRMs that don't look alike, in a real browser (Playwright + Chromium):
 *
 *  - "Classic": server-rendered. The record has an "Edit" link to an edit page
 *    with separate Street / City / State / ZIP fields, an inline "Add a note"
 *    box, and a "New task" link to a task page with a title and a due date.
 *  - "Dialog": single-page app. An icon-only Edit button (aria-label) opens a
 *    role=dialog with one Address field; "+ Note" opens a note dialog; there are
 *    no tasks, so the follow-up must stay in the note.
 *
 * Run: npm run test:crm-e2e  (needs the `playwright` package and a Chromium).
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { crmPageScript, type PageCommand } from "./pageAgent";
import type { PageDriver } from "./lookupRunner";
import { updateRecordInCrm } from "./recordUpdater";
import { draftCallNote, heardChanges, heardFollowUp, heardMentions } from "./callChanges";
import { summarizeRecord } from "./lookupRunner";
import type { PageRecord } from "./pageAgent";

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
const page = (title: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const andre = {
  first: "Andre", last: "Baptiste", phone: "(305) 555-0117", email: "andre.b@example.com",
  street: "204 Sample St", city: "Homestead", state: "FL", zip: "33030", dob: "1957-06-03",
  notes: [] as string[], tasks: [] as Array<{ title: string; due: string }>,
};

function classic(url: URL, method: string, body: string): { html?: string; redirect?: string } {
  const form = new URLSearchParams(body);
  const a = andre;
  if (url.pathname === "/contacts/1/edit" && method === "POST") {
    if (!form.get("zip") || !/^\d{5}$/.test(form.get("zip")!)) return { html: editPage("ZIP must be 5 digits") };
    for (const k of ["first", "last", "phone", "email", "street", "city", "state", "zip", "dob"] as const) a[k] = form.get(k) ?? a[k];
    return { redirect: "/contacts/1" };
  }
  if (url.pathname === "/contacts/1/edit") return { html: editPage("") };
  if (url.pathname === "/contacts/1/notes" && method === "POST") {
    a.notes.unshift(form.get("body") || "");
    return { redirect: "/contacts/1" };
  }
  if (url.pathname === "/contacts/1/tasks/new" && method === "POST") {
    if (!form.get("title")) return { html: page("New task", `<p role="alert">Title is required</p>`) };
    a.tasks.push({ title: form.get("title")!, due: form.get("due") || "" });
    return { redirect: "/contacts/1" };
  }
  if (url.pathname === "/contacts/1/tasks/new") {
    return {
      html: page("New task", `<main><h1>New task for ${esc(a.first)}</h1><form method="post">
        <label for="t-title">Title *</label><input id="t-title" name="title" required>
        <label for="t-due">Due date</label><input id="t-due" name="due" type="date">
        <label for="t-who">Assigned to</label><select id="t-who" name="who"><option>Sam</option><option>Pat</option></select>
        <button type="submit">Save task</button></form></main>`),
    };
  }
  if (url.pathname === "/contacts/1") {
    return {
      html: page(`${a.first} ${a.last}`, `<nav><a href="/contacts">Contacts</a></nav><main><h1>${esc(a.first)} ${esc(a.last)}</h1>
        <a href="/contacts/1/edit">Edit</a> <a href="/contacts/1/tasks/new">New task</a>
        <dl><dt>Phone</dt><dd>${esc(a.phone)}</dd><dt>Email</dt><dd>${esc(a.email)}</dd>
        <dt>Address</dt><dd>${esc(`${a.street}, ${a.city}, ${a.state} ${a.zip}`)}</dd><dt>Date of birth</dt><dd>${esc(a.dob)}</dd></dl>
        <section><h2>Notes</h2><form method="post" action="/contacts/1/notes"><label for="n">Add a note</label><textarea id="n" name="body"></textarea><button>Add note</button></form>
        ${a.notes.map((n) => `<p class="note">${esc(n)}</p>`).join("")}</section>
        <section><h2>Tasks</h2>${a.tasks.map((t) => `<p>${esc(t.title)} · ${esc(t.due)}</p>`).join("")}</section></main>`),
    };
  }
  return { html: page("Home", `<main><h1>Welcome</h1></main>`) };
}

function editPage(error: string): string {
  const a = andre;
  const states = ["FL", "GA", "TX"].map((s) => `<option${s === a.state ? " selected" : ""}>${s}</option>`).join("");
  return page("Edit contact", `<main><h1>Edit ${esc(a.first)} ${esc(a.last)}</h1>${error ? `<div role="alert">${esc(error)}</div>` : ""}
    <form method="post">
    <label for="e-first">First name *</label><input id="e-first" name="first" value="${esc(a.first)}" required>
    <label for="e-last">Last name *</label><input id="e-last" name="last" value="${esc(a.last)}" required>
    <label for="e-phone">Phone</label><input id="e-phone" name="phone" value="${esc(a.phone)}">
    <label for="e-email">Email</label><input id="e-email" name="email" type="email" value="${esc(a.email)}">
    <label for="e-street">Street</label><input id="e-street" name="street" value="${esc(a.street)}">
    <label for="e-city">City</label><input id="e-city" name="city" value="${esc(a.city)}">
    <label for="e-state">State</label><select id="e-state" name="state">${states}</select>
    <label for="e-zip">ZIP</label><input id="e-zip" name="zip" value="${esc(a.zip)}">
    <label for="e-dob">Date of birth</label><input id="e-dob" name="dob" type="date" value="${esc(a.dob)}">
    <button type="submit">Update contact</button></form></main>`);
}

const DIALOG = page(
  "Dialog CRM",
  `<div id="app"></div><script>
  const p = { name: "Carmen Delgado", phone: "305-555-0104", email: "c@example.com", address: "88 Bay Rd, Miami, FL 33101", notes: [] };
  function show() {
    document.getElementById('app').innerHTML = '<h2>'+p.name+'</h2><button id="edit" aria-label="Edit">✎</button><button id="note">+ Note</button>' +
      '<div><span class="field-label">Mobile</span><span>'+p.phone+'</span></div><div><span class="field-label">Email</span><span>'+p.email+'</span></div>' +
      '<div><span class="field-label">Address</span><span>'+p.address+'</span></div>' +
      '<div id="notes">'+p.notes.map(n => '<p>'+n.replace(/</g,'&lt;')+'</p>').join('')+'</div>';
    document.getElementById('edit').onclick = editDialog;
    document.getElementById('note').onclick = noteDialog;
  }
  function dialog(html, onSave) {
    const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.innerHTML = html + '<button class="x">Cancel</button><button class="ok">Save</button>';
    document.body.appendChild(d);
    const draft = {};
    d.querySelectorAll('[data-k]').forEach(el => el.addEventListener('input', () => { draft[el.dataset.k] = el.value; }));
    d.querySelector('.ok').onclick = () => { onSave(draft); d.remove(); show(); };
    d.querySelector('.x').onclick = () => d.remove();
  }
  function editDialog() {
    dialog('<h3>Edit contact</h3><label>Full name <input data-k="name" value="'+p.name+'"></label><label>Mobile <input data-k="phone" value="'+p.phone+'"></label>' +
      '<label>E-mail <input data-k="email" type="email" value="'+p.email+'"></label><label>Address <input data-k="address" value="'+p.address+'"></label>', (d) => Object.assign(p, d));
  }
  function noteDialog() { dialog('<h3>New note</h3><label>Note <textarea data-k="text"></textarea></label>', (d) => { if (d.text) p.notes.unshift(d.text); }); }
  show();
  </script>`,
);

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
  const today = new Date(2026, 11, 17);
  const results: string[] = [];
  try {
    // ——— Classic ———
    const recordUrl = `${origin}/contacts/1`;
    await driver.load(recordUrl);
    const before = summarizeRecord((await driver.run({ op: "record" })) as PageRecord, "Andre Baptiste");
    const call = [
      ["TX", "Hi Andre, how can I help?"],
      ["RX", "We just moved to 4410 Palm Avenue, Miami, and I bought a 2022 Honda Civic."],
      ["TX", "What's the ZIP at the new place?"],
      ["RX", "It's three three one three seven."],
      ["TX", "Can you confirm your date of birth?"],
      ["RX", "June third, nineteen fifty seven."],
      ["TX", "I'll send you a new quote with the Civic by Friday."],
    ].map(([direction, text]) => ({ direction, text }));
    const changes = heardChanges(before, call);
    assert(changes.length === 1 && changes[0].value === "4410 Palm Avenue, Miami, FL 33137", `classic changes: ${JSON.stringify(changes)}`);
    const mentions = heardMentions(call);
    const followUp = heardFollowUp(call, mentions, today);
    const note = draftCallNote({ customerName: before.name, when: today, durationLabel: "4:12", changes, mentions, followUp });
    const r = await updateRecordInCrm(driver, {
      recordUrl,
      name: before.name,
      changes: changes.filter((c) => c.include).map((c) => ({ slot: c.slot, label: c.label, value: c.value })),
      note,
      task: followUp,
    });
    assert(r.fields.status === "done", `classic fields: ${JSON.stringify(r.fields)}`);
    assert(andre.street === "4410 Palm Avenue" && andre.city === "Miami" && andre.state === "FL" && andre.zip === "33137", `classic stored: ${JSON.stringify(andre)}`);
    assert(andre.dob === "1957-06-03" && andre.email === "andre.b@example.com", "untouched fields kept");
    assert(r.task.status === "done" && andre.tasks[0]?.title === "Send the customer a new quote with the Civic" && andre.tasks[0]?.due === "2026-12-18", `classic task: ${JSON.stringify(r.task)} ${JSON.stringify(andre.tasks)}`);
    assert(r.note.status === "done" && andre.notes[0]?.replace(/\r\n/g, "\n") === note, `classic note: ${JSON.stringify(r.note)} ${JSON.stringify(andre.notes)}`);
    assert(r.record?.address === "4410 Palm Avenue, Miami, FL 33137", `classic read back: ${r.record?.address}`);
    results.push(`classic: address (split into 4 fields), task and note saved in ${r.ms} ms`);

    // A CRM refusal is reported, not hidden.
    const bad = await updateRecordInCrm(driver, { recordUrl, name: "Andre", changes: [{ slot: "zip", label: "ZIP", value: "331" }], note: null, task: null });
    assert(bad.fields.status === "failed" && /5 digits/.test(bad.fields.message ?? ""), `classic rejected: ${JSON.stringify(bad.fields)}`);
    results.push(`classic: bad ZIP → failed ("${bad.fields.message}")`);

    // ——— Dialog SPA ———
    const durl = `${origin}/dialog`;
    await driver.load(durl);
    const dbefore = summarizeRecord((await driver.run({ op: "record" })) as PageRecord, "Carmen Delgado");
    const dcall = [
      ["TX", "Hi Carmen! Anything new?"],
      ["RX", "Yes, my new address is 12 Coral Way, Miami."],
      ["TX", "Got it. Call you next week about the renewal?"],
      ["RX", "Sure, call me next week."],
    ].map(([direction, text]) => ({ direction, text }));
    const dchanges = heardChanges(dbefore, dcall);
    assert(dchanges.length === 1 && dchanges[0].value === "12 Coral Way, Miami, FL 33101", `dialog changes: ${JSON.stringify(dchanges)}`);
    const dfu = heardFollowUp(dcall, [], today);
    const dnote = draftCallNote({ customerName: dbefore.name, when: today, durationLabel: null, changes: dchanges, mentions: [], followUp: dfu });
    const d = await updateRecordInCrm(driver, {
      recordUrl: durl,
      name: dbefore.name,
      changes: dchanges.map((c) => ({ slot: c.slot, label: c.label, value: c.value })),
      note: dnote,
      task: dfu,
    });
    assert(d.fields.status === "done", `dialog fields: ${JSON.stringify(d.fields)}`);
    assert(d.task.status === "not_found", `dialog task: ${JSON.stringify(d.task)}`);
    assert(d.note.status === "done", `dialog note: ${JSON.stringify(d.note)}`);
    const text = String(await pg.evaluate("document.body.innerText"));
    assert(text.includes("12 Coral Way, Miami, FL 33101"), "dialog address saved");
    assert(text.includes("Follow-up: Call back") , `dialog note saved: ${text}`);
    results.push(`dialog: address and note saved, no task button → follow-up kept in the note (${d.ms} ms)`);
  } finally {
    await browser.close();
    server.close();
  }
  for (const line of results) console.log(`  ${line}`);
  console.log("recordUpdater.e2e.ts OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
