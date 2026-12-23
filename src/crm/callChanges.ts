/**
 * Save the call back into the CRM: what an existing customer said that differs
 * from their CRM record, what else they mentioned, and a short call note and
 * follow-up task the broker can save with one press at hang-up.
 *
 * Pure functions, no model: the same rules that fill a new client (heardFields)
 * read the transcript, and every value carries the customer's own words. Nothing
 * is guessed: a field nobody talked about is not a change.
 */
import type { TranscriptTurn } from "./callerMatch";
import type { CrmRecordSummary } from "./lookupRunner";
import { extractHeard } from "./heardFields";
import { parseDate, slotOf, US_STATES, type DraftField, type FieldSlot } from "./newContact";

/** Fields Amor proposes to update on an existing record. Name and phone stay as the CRM has them. */
export type ChangeSlot = "street" | "city" | "state" | "zip" | "email" | "dob";
const CHANGE_SLOTS: ChangeSlot[] = ["street", "city", "state", "zip", "email", "dob"];
const DEFAULT_LABEL: Record<ChangeSlot, string> = {
  street: "Address",
  city: "City",
  state: "State",
  zip: "ZIP code",
  email: "Email",
  dob: "Date of birth",
};

export type CallChange = {
  key: string;
  slot: ChangeSlot;
  /** The CRM's own label for the field, or Amor's when the record has no such field. */
  label: string;
  /** What the CRM record says now (null: the record has no value). */
  crmValue: string | null;
  /** What Amor proposes to write. */
  value: string;
  /** The customer's words it came from. */
  quote: string | null;
  /** Ticked: written to the CRM on Save. */
  include: boolean;
  source: "heard" | "edited";
  /** Why it starts unticked, shown to the broker. */
  caution: string | null;
};

export type MentionKind = "vehicle" | "driver" | "quote" | "life_event";

/** Something worth remembering that isn't a CRM field change: it goes in the call note and Amor's memory. */
export type CallMention = {
  kind: MentionKind;
  text: string;
  quote: string;
  /** Structured bits when the rules can read them (a quote's carrier and premium, a vehicle's year/make/model). */
  data?: Record<string, string>;
};

export type FollowUp = { title: string; due: string | null };

// ——— helpers ———

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const STREET_ABBR: Array<[RegExp, string]> = [
  [/\bstreet\b/g, "st"], [/\bavenue\b/g, "ave"], [/\broad\b/g, "rd"], [/\bdrive\b/g, "dr"], [/\blane\b/g, "ln"],
  [/\bboulevard\b/g, "blvd"], [/\bcourt\b/g, "ct"], [/\bplace\b/g, "pl"], [/\bterrace\b/g, "ter"], [/\bcircle\b/g, "cir"],
  [/\bparkway\b/g, "pkwy"], [/\bnorth\b/g, "n"], [/\bsouth\b/g, "s"], [/\beast\b/g, "e"], [/\bwest\b/g, "w"],
];
const normStreet = (s: string) => STREET_ABBR.reduce((acc, [re, to]) => acc.replace(re, to), norm(s));

const stateCode = (s: string): string | null => {
  const v = s.trim().toLowerCase();
  const hit = US_STATES.find(([name, code]) => name.toLowerCase() === v || code.toLowerCase() === v);
  return hit ? hit[1] : null;
};

/** "204 Sample St, Homestead, FL 33030" → its parts (any part may be missing). */
export function splitAddress(address: string): { street: string | null; city: string | null; state: string | null; zip: string | null } {
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  const out = { street: null as string | null, city: null as string | null, state: null as string | null, zip: null as string | null };
  if (parts.length === 0) return out;
  const last = parts[parts.length - 1];
  const sz = last.match(/^([A-Za-z][A-Za-z .]*?)\s*(\d{5}(?:-\d{4})?)?$/);
  const zipOnly = last.match(/^(\d{5}(?:-\d{4})?)$/);
  if (zipOnly) {
    out.zip = zipOnly[1];
    parts.pop();
  } else if (sz && parts.length >= 2 && stateCode(sz[1])) {
    out.state = stateCode(sz[1]);
    out.zip = sz[2] ?? null;
    parts.pop();
  }
  if (/^\d/.test(parts[0] ?? "")) out.street = parts.shift() ?? null;
  if (parts.length) out.city = parts.join(", ");
  if (!out.zip) out.zip = address.match(/\b(\d{5})(?:-\d{4})?\b(?!.*\d{5})/)?.[1] ?? null;
  return out;
}

export function joinAddress(a: { street: string | null; city: string | null; state: string | null; zip: string | null }): string {
  const tail = [a.state, a.zip].filter(Boolean).join(" ");
  return [a.street, a.city, tail].filter(Boolean).join(", ");
}

function sameValue(slot: ChangeSlot, a: string, b: string): boolean {
  if (slot === "dob") {
    const x = parseDate(a);
    const y = parseDate(b);
    if (x && y) return x.y === y.y && x.m === y.m && x.d === y.d;
  }
  if (slot === "state") return (stateCode(a) ?? norm(a)) === (stateCode(b) ?? norm(b));
  if (slot === "street") return normStreet(a) === normStreet(b);
  if (slot === "zip") return a.replace(/\D/g, "").slice(0, 5) === b.replace(/\D/g, "").slice(0, 5);
  return norm(a) === norm(b);
}

/** The first customer line after which a field's value is known: the words it came from. */
function quotesFor(turns: TranscriptTurn[], fields: DraftField[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].direction === "TX") continue;
    const heard = extractHeard(turns.slice(0, i + 1), fields);
    for (const key of Object.keys(heard)) if (!out[key]) out[key] = turns[i].text.trim();
    if (Object.keys(out).length >= fields.length) break;
  }
  return out;
}

const field = (key: string, slot: FieldSlot, label: string): DraftField => ({
  key,
  slot,
  label,
  selector: key,
  required: false,
  kind: "text",
  options: [],
  value: null,
  source: null,
  heardAt: null,
});

/**
 * Facts the customer said that differ from their CRM record. When the CRM keeps
 * the address in one field, the heard parts (street, city, ZIP…) become one
 * change to that field, keeping the parts nobody mentioned.
 */
export function heardChanges(record: CrmRecordSummary, turns: TranscriptTurn[]): CallChange[] {
  // The record's own fields, by meaning.
  const bySlot = new Map<ChangeSlot, { label: string; value: string }>();
  for (const f of record.fields) {
    const slot = slotOf(f.label) as ChangeSlot;
    if (CHANGE_SLOTS.includes(slot) && !bySlot.has(slot)) bySlot.set(slot, f);
  }
  if (!bySlot.has("email") && record.email) bySlot.set("email", { label: "Email", value: record.email });
  if (!bySlot.has("dob") && record.dateOfBirth) bySlot.set("dob", { label: "Date of birth", value: record.dateOfBirth });
  if (!bySlot.has("street") && record.address) bySlot.set("street", { label: "Address", value: record.address });

  const fields = CHANGE_SLOTS.map((slot) => field(slot, slot, bySlot.get(slot)?.label ?? DEFAULT_LABEL[slot]));
  const heard = extractHeard(turns, fields);
  if (Object.keys(heard).length === 0) return [];
  const quotes = quotesFor(turns, fields);

  const changes: CallChange[] = [];
  const add = (slot: ChangeSlot, label: string, crmValue: string | null, value: string, quote: string | null) => {
    if (crmValue && sameValue(slot, crmValue, value)) return;
    const dob = slot === "dob";
    changes.push({
      key: `${slot}:${label}`,
      slot,
      label,
      crmValue,
      value,
      quote,
      // A birth date rarely changes: a difference is more often a mishearing.
      include: !dob,
      source: "heard",
      caution: dob ? "Birth dates rarely change. Tick it only if the CRM is wrong." : null,
    });
  };

  // One combined "Address" field holds street, city, state and ZIP.
  const addr = bySlot.get("street");
  const combined = addr && /,/.test(addr.value) ? splitAddress(addr.value) : null;
  const addrParts: ChangeSlot[] = ["street", "city", "state", "zip"];
  if (combined && addr) {
    const heardAny = Boolean(heard.street) || (["city", "state", "zip"] as ChangeSlot[]).some((s) => heard[s] && !bySlot.has(s));
    if (heardAny) {
      const next = { ...combined };
      if (heard.street) next.street = heard.street;
      if (heard.city && !bySlot.has("city")) next.city = heard.city;
      if (heard.state && !bySlot.has("state")) next.state = stateCode(heard.state) ?? heard.state;
      if (heard.zip && !bySlot.has("zip")) next.zip = heard.zip;
      const value = joinAddress(next);
      const quote = quotes.street ?? quotes.city ?? quotes.zip ?? quotes.state ?? null;
      if (norm(value) !== norm(addr.value)) add("street", addr.label, addr.value, value, quote);
    }
  }

  for (const slot of CHANGE_SLOTS) {
    const value = heard[slot];
    if (!value) continue;
    const own = bySlot.get(slot);
    if (combined && slot === "street") continue;
    if (combined && !own && addrParts.includes(slot)) continue; // folded into the address above
    const v = slot === "state" ? (stateCode(value) && own && /^[A-Z]{2}$/.test(own.value.trim()) ? stateCode(value)! : value) : value;
    add(slot, own?.label ?? DEFAULT_LABEL[slot], own?.value ?? null, v, quotes[slot] ?? null);
  }
  return changes;
}

// ——— mentions: vehicles, drivers, quotes, life events ———

const MAKES =
  "Toyota|Honda|Ford|Chevrolet|Chevy|Nissan|Hyundai|Kia|Subaru|Mazda|Jeep|Ram|GMC|Dodge|Tesla|BMW|Mercedes(?:-Benz)?|Audi|Volkswagen|VW|Lexus|Acura|Volvo|Buick|Cadillac|Chrysler|Mitsubishi|Infiniti|Lincoln|Porsche|Genesis|Mini|Rivian";
const VEHICLE = new RegExp(`\\b((?:19|20)\\d{2})\\s+(${MAKES})(?:\\s+([A-Z0-9][A-Za-z0-9-]*(?:\\s+[A-Z0-9][A-Za-z0-9-]*)?))?`);
const VEHICLE_NO_YEAR = new RegExp(`\\b(?:a|an|the|my|new|used)\\s+(${MAKES})\\s+([A-Z0-9][A-Za-z0-9-]*)`);
const NEW_VEHICLE = /\b(bought|got|getting|buying|purchased|picked up|leased|leasing|financ\w+)\b[^.?!]{0,40}\b(car|truck|suv|van|minivan|vehicle|motorcycle)\b/i;
const SOLD_VEHICLE = /\b(sold|traded in|totaled|got rid of|no longer have)\b[^.?!]{0,40}\b(car|truck|suv|van|minivan|vehicle|motorcycle|\d{4})\b/i;
const DRIVER =
  /\b(?:my|our)\s+(son|daughter|wife|husband|spouse|partner|kid|teen|teenager|granddaughter|grandson|boyfriend|girlfriend|mom|dad|mother|father)\b[^.?!]{0,60}\b(licen[cs]e|permit|driving|drive|driver|behind the wheel)\b/i;
const ADD_DRIVER = /\b(add|adding|remove|removing|take off)\b[^.?!]{0,40}\b(driver|to the policy|from the policy|on the policy)\b/i;
const CARRIERS =
  "Progressive|Geico|GEICO|State Farm|Allstate|Liberty Mutual|Nationwide|Farmers|Travelers|USAA|American Family|Erie|Mercury|Kemper|The General|Root|Lemonade|Citizens|Universal|Florida Peninsula|Heritage|Safeco|Hartford|Infinity|Bristol West|Dairyland|Openly|Kin|Hippo|Clearcover|Branch|Plymouth Rock|Amica|Chubb|Foremost|Assurant|Oscar|Ambetter|Blue Cross|Aetna|Cigna|UnitedHealthcare|Humana|Molina";
const CARRIER = new RegExp(`\\b(${CARRIERS})\\b`, "i");
const MONEY = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?|\b(\d{2,5}(?:,\d{3})?)\s+(?:dollars|bucks)\b/i;
const PERIOD = /\b(a|per|each|every)\s+(month|year)\b|\bmonthly\b|\b(?:annual(?:ly)?|yearly)\b|\b(six|6|twelve|12)[- ]months?\b/i;
const LIFE = /\b(moved|moving|new (?:house|home|place|job)|bought a (?:house|home|condo)|got married|getting married|divorce\w*|(?:having|had) a baby|baby on the way|retir\w+|new business|started a business|graduat\w+)\b/i;
const LINE = /\b(auto|car|home|homeowners?|condo|renters?|health|life|umbrella|flood|business|commercial)\b/i;

function periodOf(text: string): string | null {
  const m = text.match(PERIOD);
  if (!m) return null;
  const s = m[0].toLowerCase();
  if (/month/.test(s) && /six|6|twelve|12/.test(s)) return /six|6/.test(s) ? "6 months" : "12 months";
  if (/month/.test(s)) return "month";
  return "year";
}

function premiumOf(text: string): string | null {
  const m = text.match(MONEY);
  if (!m) return null;
  const whole = (m[1] ?? m[3] ?? "").replace(/,/g, "");
  if (!whole) return null;
  return m[2] ? `${whole}.${m[2]}` : whole;
}

/**
 * What else the call was about, read from both sides (a broker reading a quote
 * counts). Each mention keeps the sentence it came from; nothing is inferred.
 */
export function heardMentions(turns: TranscriptTurn[]): CallMention[] {
  const out: CallMention[] = [];
  const seen = new Set<string>();
  const push = (m: CallMention) => {
    const k = `${m.kind}|${norm(m.text)}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(m);
  };
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    const text = (t.text || "").trim();
    if (!text) continue;
    const customer = t.direction !== "TX";

    const v = text.match(VEHICLE);
    const v2 = v ? null : text.match(VEHICLE_NO_YEAR);
    const sold = SOLD_VEHICLE.test(text);
    if (v || v2) {
      const year = v?.[1] ?? "";
      const make = (v?.[2] ?? v2?.[1] ?? "").replace(/^Chevy$/i, "Chevrolet");
      const model = (v?.[3] ?? v2?.[2] ?? "").trim();
      const name = [year, make, model].filter(Boolean).join(" ");
      push({
        kind: "vehicle",
        text: sold ? `${name} (sold or replaced)` : /\b(bought|got|getting|buying|purchased|picked up|leased|leasing|new)\b/i.test(text) ? `${name} (new)` : name,
        quote: text,
        data: { ...(year ? { year } : {}), make, ...(model ? { model } : {}), ...(sold ? { status: "removed" } : {}) },
      });
    } else if (customer && NEW_VEHICLE.test(text)) {
      push({ kind: "vehicle", text: "New vehicle (model not said)", quote: text });
    } else if (customer && sold) {
      push({ kind: "vehicle", text: "Vehicle sold or replaced", quote: text, data: { status: "removed" } });
    }

    const d = text.match(DRIVER);
    if (d) push({ kind: "driver", text: `${d[1][0].toUpperCase()}${d[1].slice(1).toLowerCase()} ${/permit/i.test(text) ? "has a learner's permit" : "may need to be added as a driver"}`, quote: text, data: { relation: d[1].toLowerCase() } });
    else if (customer && ADD_DRIVER.test(text)) push({ kind: "driver", text: /remov|take off/i.test(text) ? "Driver to remove" : "Driver to add", quote: text });

    const carrier = text.match(CARRIER)?.[1];
    const premium = premiumOf(text);
    if (carrier && premium) {
      const period = periodOf(text);
      const line = text.match(LINE)?.[1]?.toLowerCase();
      const label = `${carrier} $${Number(premium).toLocaleString("en-US")}${period ? ` / ${period}` : ""}${line ? ` (${line})` : ""}`;
      push({
        kind: "quote",
        text: label,
        quote: text,
        data: { carrier, premium, ...(period ? { period } : {}), ...(line ? { line } : {}), said_by: customer ? "customer" : "broker" },
      });
    }

    if (customer) {
      const life = text.match(LIFE);
      if (life) push({ kind: "life_event", text: life[1][0].toUpperCase() + life[1].slice(1).toLowerCase(), quote: text });
    }
  }
  return out;
}

// ——— follow-up task and call note ———

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
};

/** "tomorrow", "next week", "on Friday", "in three days" → a date (local). */
export function dueFrom(text: string, today: Date): string | null {
  const t = text.toLowerCase();
  if (/\btoday|this afternoon|tonight|later today\b/.test(t)) return iso(today);
  if (/\btomorrow\b/.test(t)) return iso(addDays(today, 1));
  const inDays = t.match(/\bin (\d+|one|two|three|four|five|six|seven|a couple of) days?\b/);
  if (inDays) {
    const n = ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, "a couple of": 2 } as Record<string, number>)[inDays[1]] ?? Number(inDays[1]);
    if (n > 0 && n < 60) return iso(addDays(today, n));
  }
  if (/\bnext week\b/.test(t)) return iso(addDays(today, 7));
  if (/\b(end of (the|this) week|this week)\b/.test(t)) return iso(addDays(today, Math.max(0, 5 - today.getDay())));
  if (/\bnext month\b/.test(t)) return iso(addDays(today, 30));
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${WEEKDAYS[i]}\\b`).test(t)) {
      const diff = (i - today.getDay() + 7) % 7 || 7;
      return iso(addDays(today, diff));
    }
  }
  return null;
}

const PROMISE =
  /\b(i'll|i will|we'll|we will|let me|i can|i'm going to|going to)\s+(send|email|e-mail|text|call|get back|follow up|run|shop|requote|re-quote|look into|check|update|add|prepare|put together)\b[^.?!]*/i;
const ASK = /\b(call me|text me|email me|send me|get back to me|let me know)\b[^.?!]*/i;

/** A follow-up the broker promised (or the customer asked for), with its due date when one was said. */
export function heardFollowUp(turns: TranscriptTurn[], mentions: CallMention[], today: Date): FollowUp | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const text = (turns[i].text || "").trim();
    const m = turns[i].direction === "TX" ? text.match(PROMISE) : text.match(ASK);
    if (!m) continue;
    let title = m[0]
      .replace(/^(i'll|i will|we'll|we will|let me|i can|i'm going to|going to)\s+/i, "")
      .replace(/^(call me|text me|email me|send me|get back to me|let me know)/i, (s) =>
        s.toLowerCase().startsWith("send me") ? "Send" : s.toLowerCase().startsWith("email me") ? "Email" : s.toLowerCase().startsWith("text me") ? "Text" : "Call back",
      )
      .replace(/\byou\b/gi, "the customer")
      .replace(/\byour\b/gi, "their")
      .replace(/\s+/g, " ")
      .trim();
    title = title
      .replace(/\s+(?:by|before|on|until)\s+(?:\w+day|tomorrow|today|next \w+|(?:the )?end of .*)$/i, "")
      .replace(/\s+(?:tomorrow|today|next week|this week|later today)$/i, "")
      .replace(/[,\s]+$/, "");
    if (!title) continue;
    title = title[0].toUpperCase() + title.slice(1);
    if (title.length > 90) title = `${title.slice(0, 87).trimEnd()}…`;
    const around = [text, turns[i + 1]?.text ?? ""].join(" ");
    return { title, due: dueFrom(around, today) };
  }
  const q = mentions.find((m) => m.kind === "quote");
  if (q) return { title: "Follow up on the quote", due: iso(addDays(today, 2)) };
  return null;
}

const fmtDay = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const fmtDue = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

/** A short call note in plain words. The broker edits it before saving. */
export function draftCallNote(input: {
  customerName: string | null;
  when: Date;
  durationLabel: string | null;
  changes: CallChange[];
  mentions: CallMention[];
  followUp: FollowUp | null;
}): string {
  const lines: string[] = [];
  lines.push(`Call${input.customerName ? ` with ${input.customerName}` : ""} on ${fmtDay(input.when)}${input.durationLabel ? ` (${input.durationLabel})` : ""}.`);
  const updated = input.changes.filter((c) => c.include);
  if (updated.length) lines.push(`Updated: ${updated.map((c) => `${c.label} → ${c.value}`).join("; ")}.`);
  const vehicles = input.mentions.filter((m) => m.kind === "vehicle").map((m) => m.text);
  const drivers = input.mentions.filter((m) => m.kind === "driver").map((m) => m.text);
  const quotes = input.mentions.filter((m) => m.kind === "quote").map((m) => m.text);
  // "Moved" says nothing the new address doesn't already say.
  const movedShown = updated.some((c) => c.slot === "street");
  const life = input.mentions.filter((m) => m.kind === "life_event" && !(movedShown && /^mov/i.test(m.text))).map((m) => m.text);
  if (vehicles.length) lines.push(`Vehicles: ${vehicles.join("; ")}.`);
  if (drivers.length) lines.push(`Drivers: ${drivers.join("; ")}.`);
  if (quotes.length) lines.push(`Quotes discussed: ${quotes.join("; ")}.`);
  if (life.length) lines.push(`Mentioned: ${life.join("; ")}.`);
  if (input.followUp) lines.push(`Follow-up: ${input.followUp.title}${input.followUp.due ? ` by ${fmtDue(input.followUp.due)}` : ""}.`);
  return lines.join("\n");
}
