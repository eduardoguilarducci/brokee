import { interpretForm } from "./formInterpreter";
import type { CrmFormField } from "./newContact";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const FORM: CrmFormField[] = [
  { selector: "#n", label: "Nombre completo", required: false, kind: "text", options: [] },
  { selector: "#p", label: "Celular", required: false, kind: "tel", options: [] },
  { selector: "#o", label: "Owner", required: false, kind: "select", options: ["James", "Kevin"], defaultValue: "James" },
];
const model = { preset: "openai", model: "test", baseURL: "https://model.test/v1", apiKey: "k" };
let calls = 0;
let sent = "";
const fakeFetch = (async (_url: string, init: { body: string }) => {
  calls++;
  sent = init.body;
  const content = JSON.stringify({ fields: [{ i: 0, slot: "full_name", ask: true, question: "¿Su nombre?" }, { i: 1, slot: "phone", ask: true }, { i: 2, slot: "other", ask: false }] });
  return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
}) as unknown as typeof fetch;

(async () => {
  const cache = new Map<string, CrmFormField[]>();
  const a = await interpretForm(FORM, { model, cache, fetchImpl: fakeFetch });
  assert(a.by === "model", `by model: ${a.by}`);
  assert(a.fields[0].slot === "full_name" && a.fields[0].required, "a label in Spanish understood by the model");
  assert(a.fields[1].slot === "phone" && a.fields[1].required, "Celular is the phone");
  assert(!a.fields[2].required, "agency field not asked");
  assert(!sent.includes("defaultValue"), "only labels, kinds, choices are sent");
  const b = await interpretForm(FORM, { model, cache, fetchImpl: fakeFetch });
  assert(b.note === "cached" && calls === 1, "same form shape: no second model call");

  // Slow model: rules take over.
  const slow = (async (_u: string, init: { signal: AbortSignal }) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
  const c = await interpretForm(FORM, { model, timeoutMs: 50, fetchImpl: slow });
  assert(c.by === "rules" && c.note === "model too slow", `slow → rules: ${c.by} ${c.note}`);
  // No model configured.
  const d = await interpretForm(FORM, { model: null });
  // Rules only know English labels; the input type still finds the phone. This is why the model reads the form.
  assert(d.by === "rules" && d.fields.filter((f) => f.required).map((f) => f.selector).join() === "#p", "rules: phone by input type");
  console.log("formInterpreter.test.ts OK");
})();
