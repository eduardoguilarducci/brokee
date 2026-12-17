import { mergeHeardName } from "./heardFields";
import { interpretHeardName, nameFromQuote } from "./nameInterpreter";
import type { DraftField } from "./newContact";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const thiago = [
  { direction: "TX", text: "I'm talking with Thiago?" },
  { direction: "TX", text: "Hey, Tiago. It's Eduardo from Amor Insurance." },
  { direction: "TX", text: "is it at Thiago Barros. Right? Ok." },
];

{
  const n = nameFromQuote(thiago, "Thiago Barros");
  assert(n?.firstName === "Thiago" && n.lastName === "Barros", `quote in the transcript: ${JSON.stringify(n)}`);
  const lower = nameFromQuote(thiago, "thiago barros");
  assert(lower?.firstName === "Thiago" && lower.lastName === "Barros", `casing comes from the transcript: ${JSON.stringify(lower)}`);
  assert(nameFromQuote(thiago, "Jane Doe") === null, "a name that was never said is dropped");
  assert(nameFromQuote(thiago, "Eduardo") === null, "the broker introducing himself is not the caller");
  assert(nameFromQuote(thiago, "Eduardo from Amor") === null, "a company introduction is not a name");
  const surname = nameFromQuote(thiago, "Barros");
  assert(surname?.lastName === "Barros" && !surname.firstName, `a single quoted word is the surname: ${JSON.stringify(surname)}`);
  const brokerSide = nameFromQuote([{ direction: "TX", text: "It's Michael Okafor." }], "Michael Okafor");
  assert(brokerSide?.firstName === "Michael" && brokerSide.lastName === "Okafor", "a full name on the broker side still counts");
}

{
  const fields: DraftField[] = [
    { selector: "#f", label: "First name", required: true, kind: "text", options: [], key: "#f", slot: "first_name", value: null, source: null, heardAt: null },
    { selector: "#l", label: "Last name", required: true, kind: "text", options: [], key: "#l", slot: "last_name", value: null, source: null, heardAt: null },
    { selector: "#n", label: "Full name", required: false, kind: "text", options: [], key: "#n", slot: "full_name", value: null, source: null, heardAt: null },
  ];
  const filled = mergeHeardName(fields, {}, "Thiago Barros");
  assert(filled["#f"] === "Thiago" && filled["#l"] === "Barros" && filled["#n"] === "Thiago Barros", `draft gets the accepted name: ${JSON.stringify(filled)}`);
  const kept = mergeHeardName(fields, { "#f": "Tiago" }, "Thiago Barros");
  assert(kept["#f"] === "Tiago" && kept["#l"] === "Barros", "a value already heard stays");
  assert(Object.keys(mergeHeardName(fields, {}, "maria@example.com")).length === 0, "an email is not a name");
}

const model = { preset: "openai", model: "test", baseURL: "https://model.test/v1", apiKey: "k" };

(async () => {
  const quoting = (quote: string | null) =>
    (async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ quote }) } }] }) })) as unknown as typeof fetch;

  const yes = await interpretHeardName(thiago, { model, fetchImpl: quoting("Thiago Barros") });
  assert(yes.by === "model" && yes.name?.firstName === "Thiago" && yes.name.lastName === "Barros", `model quote accepted: ${JSON.stringify(yes)}`);

  const invented = await interpretHeardName(thiago, { model, fetchImpl: quoting("Jane Doe") });
  assert(invented.name === null && invented.by === "rules" && invented.note === "quote not in the transcript", `invented name dropped: ${invented.note}`);

  const none = await interpretHeardName(thiago, { model: null });
  assert(none.name === null && none.by === "rules" && none.note === "no model configured", `no model: ${none.note}`);

  const slow = (async (_u: string, init: { signal: AbortSignal }) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
  const timed = await interpretHeardName(thiago, { model, timeoutMs: 30, fetchImpl: slow });
  assert(timed.name === null && timed.note === "model too slow", `slow model stays quiet: ${timed.note}`);

  console.log("nameInterpreter.test.ts OK");
})();
