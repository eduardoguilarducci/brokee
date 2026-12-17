/**
 * Made-up insurance web apps for the navigation engine's end-to-end tests and
 * benchmark. Each one stresses something different (unfamiliar labels,
 * multi-step, conditional fields, validation, modal, slow app, session expiry).
 * None imitates a real product. Submissions are kept in memory so tests can
 * check exactly what was saved, and how many times.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

type Field = { label: string; name: string; id?: string; type?: string; options?: string[]; required?: boolean; showIf?: { name: string; value: string } };

export type Submission = { app: string; at: number; data: Record<string, string> };

const STATES = ["", "FL", "TX", "CA", "NY", "GA"];
const LOB = ["", "Auto", "Home", "Health"];

function fieldHtml(f: Field): string {
  const id = f.id ?? `f_${f.name}`;
  const req = f.required ? " required" : "";
  const style = f.showIf ? ` data-show-name="${f.showIf.name}" data-show-value="${f.showIf.value}" style="display:none"` : "";
  const control = f.options
    ? `<select id="${id}" name="${f.name}"${req}>${f.options.map((o) => `<option value="${o}">${o || "Choose…"}</option>`).join("")}</select>`
    : `<input id="${id}" name="${f.name}" type="${f.type ?? "text"}"${req}>`;
  return `<div class="row"${style}><label for="${id}">${f.label}${f.required ? " *" : ""}</label>${control}</div>`;
}

function shell(title: string, body: string, script = ""): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:sans-serif;margin:24px}.row{margin:6px 0}label{display:inline-block;width:220px}
.error{font-weight:bold}[role=dialog]{position:fixed;top:80px;left:80px;background:Canvas;border:2px solid;padding:20px}</style></head>
<body><header><a href="/">Home</a> <input type="search" aria-label="Search clients" placeholder="Search"></header>
<main><h1>${title}</h1>${body}<div id="status" role="status"></div></main>
<script>
function collect(form){const d={};for(const el of form.elements){if(el.name&&el.offsetParent!==null)d[el.name]=el.value;}return d}
async function send(app,data){const r=await fetch('/api/submit/'+app,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});return r.json()}
function wireConditionals(){const apply=()=>document.querySelectorAll('[data-show-name]').forEach(row=>{const src=document.querySelector('[name='+row.dataset.showName+']');row.style.display=src&&src.value===row.dataset.showValue?'':'none'});document.addEventListener('change',apply);apply()}
${script}
</script></body></html>`;
}

const BASE_FIELDS: Field[] = [
  { label: "First Name", name: "first_name", required: true },
  { label: "Last Name", name: "last_name", required: true },
  { label: "Date of Birth", name: "dob" },
  { label: "Phone", name: "phone", type: "tel", required: true },
  { label: "Email", name: "email", type: "email" },
  { label: "Street Address", name: "street" },
  { label: "City", name: "city" },
  { label: "State", name: "state", options: STATES },
  { label: "ZIP Code", name: "zip" },
  { label: "Gender", name: "gender", options: ["", "Female", "Male", "Other"] },
  { label: "Marital Status", name: "marital", options: ["", "Single", "Married", "Divorced", "Widowed"] },
  { label: "Occupation", name: "occupation" },
  { label: "Line of Business", name: "lob", options: LOB },
  { label: "Current Carrier", name: "carrier" },
  { label: "Effective Date", name: "effective" },
];

function formPage(app: string, title: string, fields: Field[], opts: { saveLabel?: string; validate?: string; slowMs?: number; modalAfterMs?: number; renderDelayMs?: number } = {}): string {
  const form = `<form id="form" onsubmit="return false">${fields.map(fieldHtml).join("")}
  <div id="errors"></div><button type="button" id="save">${opts.saveLabel ?? "Save Customer"}</button> <button type="button">Cancel</button></form>`;
  const body = opts.renderDelayMs ? `<div id="mount">Loading…</div><template id="tpl">${form}</template>` : form;
  const script = `
  function boot(){
    wireConditionals();
    document.getElementById('save').addEventListener('click', async () => {
      const form=document.getElementById('form'); const data=collect(form); const errs=[];
      for (const el of form.elements) if (el.required && el.offsetParent!==null && !el.value) errs.push(el.name+' is required');
      ${opts.validate ?? ""}
      const box=document.getElementById('errors'); box.innerHTML='';
      if (errs.length){ for(const e of errs){const p=document.createElement('p');p.className='error';p.setAttribute('role','alert');p.textContent=e;box.appendChild(p)} return }
      document.getElementById('status').textContent='Saving…';
      ${opts.slowMs ? `await new Promise(r=>setTimeout(r,${opts.slowMs}));` : ""}
      const res=await send('${app}',data);
      document.querySelector('main').innerHTML='<h1>Customer saved</h1><p>Record '+res.id+'</p>';
    });
    ${opts.modalAfterMs ? `let shown=false; document.addEventListener('input',()=>{ if(shown) return; shown=true; setTimeout(()=>{const d=document.createElement('div');d.setAttribute('role','dialog');d.innerHTML='<p>Your session will expire in 5 minutes.</p><button type="button" id="dismiss">Dismiss</button>';document.body.appendChild(d);d.querySelector('button').onclick=()=>d.remove()}, ${opts.modalAfterMs}) });` : ""}
  }
  ${opts.renderDelayMs ? `setTimeout(()=>{document.getElementById('mount').outerHTML=document.getElementById('tpl').innerHTML;boot()}, ${opts.renderDelayMs});` : "boot();"}`;
  return shell(title, body, script);
}

function multiStep(app: string): string {
  const pages: Field[][] = [
    [
      { label: "First Name", name: "first_name", required: true },
      { label: "Last Name", name: "last_name", required: true },
      { label: "Date of Birth", name: "dob" },
    ],
    [
      { label: "Mobile Phone", name: "phone", type: "tel" },
      { label: "Email Address", name: "email", type: "email" },
    ],
    [
      { label: "Street Address", name: "street" },
      { label: "City", name: "city" },
      { label: "State", name: "state", options: STATES },
      { label: "ZIP", name: "zip" },
    ],
  ];
  const script = `
  const pages=${JSON.stringify(pages.map((p) => p.map(fieldHtml).join("")))}; const data={}; let i=0;
  function render(){ const m=document.getElementById('wizard');
    m.innerHTML='<h2>Step '+(i+1)+' of 3</h2><form id="form" onsubmit="return false">'+pages[i]+'</form>'+(i<2?'<button type="button" id="next">Next</button>':'<button type="button" id="save">Save Customer</button>');
    const go=()=>{Object.assign(data,collect(document.getElementById('form')));};
    if(i<2) document.getElementById('next').onclick=()=>{go(); setTimeout(()=>{i++;render()},150)};
    else document.getElementById('save').onclick=async()=>{go(); const res=await send('${app}',data); m.innerHTML='<h2>Customer saved</h2><p>Record '+res.id+'</p>'};
  }
  render();`;
  return shell("New client wizard", `<div id="wizard"></div>`, script);
}

const UNFAMILIAR: Field[] = [
  { label: "Insured Given Name", name: "a1", id: "x91" },
  { label: "Insured Family Name", name: "a2", id: "x92" },
  { label: "Best number to reach", name: "a3", id: "x93" },
  { label: "Electronic mail", name: "a4", id: "x94" },
  { label: "Born on", name: "a5", id: "x95" },
  { label: "Municipality", name: "a6", id: "x96" },
  { label: "Postal Code", name: "a7", id: "x97" },
];

const CONDITIONAL: Field[] = [
  { label: "First Name", name: "first_name" },
  { label: "Last Name", name: "last_name" },
  { label: "Line of Business", name: "lob", options: LOB },
  { label: "Vehicle Year", name: "vyear", showIf: { name: "lob", value: "Auto" } },
  { label: "Make", name: "vmake", showIf: { name: "lob", value: "Auto" } },
  { label: "Vehicle Model", name: "vmodel", showIf: { name: "lob", value: "Auto" } },
  { label: "Year Built", name: "hyear", showIf: { name: "lob", value: "Home" } },
];

const SENSITIVE: Field[] = [
  { label: "First Name", name: "first_name" },
  { label: "Last Name", name: "last_name" },
  { label: "Social Security Number", name: "ssn" },
  { label: "Phone", name: "phone" },
];

/** Version 2 of app "a": a redesign renamed a field and changed every id. */
function relabeled(variant: "ids" | "labels"): Field[] {
  return BASE_FIELDS.map((f, i) => {
    const g = { ...f, id: `r${i}_${variant}`, name: variant === "labels" ? `c${i}` : `${f.name}_v2` };
    if (variant === "labels" && f.name === "phone") {
      g.label = "Best number to reach";
      g.type = "text";
    }
    if (variant === "labels" && f.name === "first_name") g.label = "Given Name";
    return g;
  });
}

export type TestServer = { url: string; submissions: Submission[]; reset(): void; close(): Promise<void> };

export async function startTestApps(): Promise<TestServer> {
  const submissions: Submission[] = [];
  let seq = 1000;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const html = (s: string) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(s);
    };
    if (req.method === "POST" && url.pathname.startsWith("/api/submit/")) {
      let body = "";
      for await (const c of req) body += c;
      const app = url.pathname.split("/").pop() ?? "?";
      submissions.push({ app, at: Date.now(), data: JSON.parse(body || "{}") });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: ++seq }));
      return;
    }
    switch (url.pathname) {
      case "/a/new":
        return html(formPage("a", "New customer", BASE_FIELDS));
      case "/a2/new":
        return html(formPage("a", "New customer", relabeled("ids")));
      case "/a3/new":
        return html(formPage("a", "New customer", relabeled("labels")));
      case "/b/new":
        return html(formPage("b", "Add insured", UNFAMILIAR, { saveLabel: "Save" }));
      case "/c/new":
        return html(multiStep("c"));
      case "/d/new":
        return html(formPage("d", "New quote", CONDITIONAL, { saveLabel: "Save" }));
      case "/e/new":
        return html(
          formPage("e", "New customer", BASE_FIELDS.slice(0, 5), {
            validate: "if (data.phone && !/^\\(\\d{3}\\) \\d{3}-\\d{4}$/.test(data.phone)) errs.push('Phone must look like (305) 555-0117');",
          }),
        );
      case "/f/new":
        return html(formPage("f", "New customer", BASE_FIELDS.slice(0, 6), { modalAfterMs: 50 }));
      case "/g/new":
        return html(formPage("g", "New customer", BASE_FIELDS.slice(0, 6), { slowMs: 1200, renderDelayMs: 700 }));
      case "/h/new":
        res.writeHead(302, { location: "/h/login" });
        return res.end();
      case "/h/login":
        return html(shell("Sign in", `<form><label for="u">Email</label><input id="u" type="email"><label for="p">Password</label><input id="p" type="password"><button>Sign in</button></form>`).replace(/<header>.*?<\/header>/s, ""));
      case "/s/new":
        return html(formPage("s", "New customer", SENSITIVE));
      default:
        return html(shell("Home", `<p>Test apps</p>`));
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    submissions,
    reset: () => submissions.splice(0, submissions.length),
    close: () => new Promise((r) => server.close(() => r())),
  };
}

/** A believable customer (made up). */
export const CUSTOMER: Record<string, string> = {
  first_name: "Maria",
  last_name: "Lopez",
  date_of_birth: "03/09/1981",
  phone: "(512) 555-0142",
  email: "maria.lopez@example.com",
  street: "12 Main St",
  city: "Austin",
  state: "TX",
  zip: "78701",
  gender: "Female",
  marital_status: "Married",
  occupation: "Teacher",
  line_of_business: "Auto",
  carrier: "Acme Mutual",
  effective_date: "01/15/2027",
};
