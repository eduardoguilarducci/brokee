/**
 * Amor's local data folder: what happened on each call and what Amor knows about
 * each customer, as plain JSON / Markdown files a person can open and read.
 * No database yet; the layout is meant to load into one later almost as is.
 *
 *   <root>/
 *     README.md                                  what is where (written once)
 *     calls/YYYY/MM/DD/<callId>/
 *       call.json        who, when, how long, which customer
 *       transcript.json  both sides, as Amor heard them
 *       crm-before.json  the CRM record as Amor read it during the call
 *       facts.jsonl      one line per thing heard: changes and mentions, with the words
 *       save.json        what the broker saved at hang-up and what the CRM accepted
 *     customers/<customerId>/
 *       profile.json     best current picture; every fact has source + date + call
 *       timeline.jsonl   one line per event: call, CRM update, note, follow-up, quote…
 *       quotes/<id>.json quotes discussed on calls
 *       memory.md        short summary Amor reads before the next call
 *
 * Plain Node (fs/path/crypto): runs in Electron's main process and in tests.
 * Writes go to a temp file and are renamed, so a crash never leaves half a file.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type {
  CallCapture,
  CallOutcome,
  CustomerContext,
  CustomerProfile,
  Fact,
  QuoteRecord,
  TimelineEvent,
} from "../src/memory/types";
import type { CallChange, CallMention } from "../src/crm/callChanges";

type CallFile = {
  schema: "amor.call/1";
  callId: string;
  customerId: string | null;
  startedAt: string | null;
  endedAt: string;
  durationSec: number | null;
  direction: "inbound" | "outbound";
  phone: string;
  customerName: string | null;
  crmRecordUrl: string | null;
  crmHost: string | null;
  saved: CallOutcome["kind"] | null;
};

const README = `# Amor data folder

Everything Amor remembers, as files you can open. The CRM stays the official
record; this is Amor's memory of calls and customers.

- \`calls/YYYY/MM/DD/<callId>/\`: one folder per call.
  - \`call.json\`: who, when, how long, which customer.
  - \`transcript.json\`: both sides, as Amor heard them.
  - \`crm-before.json\`: the CRM record as Amor read it during the call.
  - \`facts.jsonl\`: one line per thing heard (a changed address, a new car, a quote), with the words it came from.
  - \`save.json\`: what was saved at hang-up and what the CRM accepted.
- \`customers/<customerId>/\`: one folder per customer.
  - \`profile.json\`: Amor's current picture. Every fact says where it came from (crm, call or broker) and when.
  - \`timeline.jsonl\`: one line per event, oldest first.
  - \`quotes/\`: quotes discussed on calls.
  - \`memory.md\`: the short summary Amor reads before the next call.

These files hold personal data (addresses, birth dates). Keep this folder out of
cloud sync and shared drives.
`;

const nowIso = () => new Date().toISOString();
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 80) || "call";
const tail10 = (phone: string) => phone.replace(/\D/g, "").slice(-10);
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
const sameName = (a: string | null, b: string | null) => !a || !b || slug(a) === slug(b);

function writeAtomic(path: string, data: string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}
const writeJson = (path: string, value: unknown) => writeAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}
const appendJsonl = (path: string, rows: unknown[]) => {
  if (rows.length) appendFileSync(path, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
};

/** Record fields → fact keys Amor tracks. */
function factKeyOf(label: string): string | null {
  const l = label.toLowerCase();
  if (/e-?mail/.test(l)) return "email";
  if (/birth|^dob$/.test(l)) return "dob";
  if (/zip|postal/.test(l)) return "zip";
  if (/^city$|town/.test(l)) return "city";
  if (/^state$/.test(l)) return "state";
  if (/street|address/.test(l)) return "address";
  if (/phone|mobile|cell/.test(l)) return "phone";
  if (/line of business|^lob$|^lines?$|^type$/.test(l)) return "line";
  if (/carrier/.test(l)) return "carrier";
  if (/renew|x-?date|expiration/.test(l)) return "renewal";
  if (/premium/.test(l)) return "premium";
  if (/^status$/.test(l)) return "status";
  return null;
}
const changeFactKey = (c: CallChange) => (c.slot === "street" ? "address" : c.slot);

function setFact(profile: CustomerProfile, key: string, fact: Fact): void {
  const cur = profile.facts[key];
  // Latest wins: a CRM read after the broker's save is the CRM's newer truth.
  if (!cur || cur.seenAt <= fact.seenAt) profile.facts[key] = fact;
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const fmtDur = (s: number | null) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const FACT_LABEL: Record<string, string> = {
  address: "Address",
  city: "City",
  state: "State",
  zip: "ZIP",
  email: "Email",
  dob: "Date of birth",
  phone: "Phone",
  line: "Lines",
  carrier: "Carrier",
  renewal: "Renewal",
  premium: "Premium",
  status: "Status",
};

export class AmorStore {
  constructor(readonly root: string) {}

  private ensureRoot(): void {
    mkdirSync(join(this.root, "calls"), { recursive: true });
    mkdirSync(join(this.root, "customers"), { recursive: true });
    const readme = join(this.root, "README.md");
    if (!existsSync(readme)) writeAtomic(readme, README);
  }

  // ——— paths ———

  private callDir(callId: string, endedAt: string): string {
    const d = new Date(endedAt);
    const y = String(d.getFullYear());
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return join(this.root, "calls", y, m, day, safe(callId));
  }

  /** Find a call's folder by id (it may have been written on another day). */
  findCallDir(callId: string): string | null {
    const id = safe(callId);
    const base = join(this.root, "calls");
    if (!existsSync(base)) return null;
    const years = readdirSync(base).sort().reverse();
    for (const y of years) {
      for (const m of readdirSync(join(base, y)).sort().reverse()) {
        for (const d of readdirSync(join(base, y, m)).sort().reverse()) {
          const dir = join(base, y, m, d, id);
          if (existsSync(join(dir, "call.json"))) return dir;
        }
      }
    }
    return null;
  }

  private customerDir(id: string): string {
    return join(this.root, "customers", id);
  }

  // ——— customers ———

  private allProfiles(): CustomerProfile[] {
    const base = join(this.root, "customers");
    if (!existsSync(base)) return [];
    return readdirSync(base)
      .map((id) => readJson<CustomerProfile>(join(base, id, "profile.json")))
      .filter((p): p is CustomerProfile => Boolean(p));
  }

  /**
   * Who a call was with: the CRM record first; then the phone, but only when the
   * names don't disagree (households share numbers).
   */
  findCustomer(q: { crmRecordUrl?: string | null; phone?: string | null; name?: string | null }): CustomerProfile | null {
    const all = this.allProfiles();
    if (q.crmRecordUrl) {
      const hit = all.find((p) => p.crm.recordUrl === q.crmRecordUrl);
      if (hit) return hit;
    }
    const digits = q.phone ? tail10(q.phone) : "";
    if (digits.length >= 7) {
      const byPhone = all.filter((p) => p.phones.some((x) => tail10(x) === digits));
      const named = byPhone.filter((p) => sameName(p.name, q.name ?? null) && (!q.crmRecordUrl || !p.crm.recordUrl));
      if (q.name) {
        const exact = named.filter((p) => p.name && slug(p.name) === slug(q.name!));
        if (exact.length === 1) return exact[0];
      }
      if (named.length === 1) return named[0];
    }
    return null;
  }

  private newProfile(name: string | null, phone: string): CustomerProfile {
    const base = slug(name ?? "") || `caller-${tail10(phone).slice(-4) || "unknown"}`;
    let id = `${base}-${randomBytes(2).toString("hex")}`;
    while (existsSync(this.customerDir(id))) id = `${base}-${randomBytes(2).toString("hex")}`;
    const at = nowIso();
    return {
      schema: "amor.customer/1",
      id,
      name,
      phones: phone ? [phone] : [],
      crm: { recordUrl: null, host: null, fields: [], readAt: null },
      facts: {},
      vehicles: [],
      drivers: [],
      lifeEvents: [],
      followUps: [],
      calls: [],
      createdAt: at,
      updatedAt: at,
    };
  }

  readProfile(id: string): CustomerProfile | null {
    return readJson<CustomerProfile>(join(this.customerDir(id), "profile.json"));
  }

  private saveProfile(p: CustomerProfile, timeline: TimelineEvent[]): void {
    const dir = this.customerDir(p.id);
    mkdirSync(join(dir, "quotes"), { recursive: true });
    p.updatedAt = nowIso();
    writeJson(join(dir, "profile.json"), p);
    appendJsonl(join(dir, "timeline.jsonl"), timeline);
    writeAtomic(join(dir, "memory.md"), this.renderMemory(p));
  }

  private readTimeline(id: string): TimelineEvent[] {
    try {
      return readFileSync(join(this.customerDir(id), "timeline.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as TimelineEvent);
    } catch {
      return [];
    }
  }

  private readQuotes(id: string): QuoteRecord[] {
    const dir = join(this.customerDir(id), "quotes");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => readJson<QuoteRecord>(join(dir, f)))
      .filter((q): q is QuoteRecord => Boolean(q))
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  private addMentions(p: CustomerProfile, mentions: CallMention[], callId: string, at: string): TimelineEvent[] {
    const events: TimelineEvent[] = [];
    for (const m of mentions) {
      if (m.kind === "vehicle") {
        if (p.vehicles.some((v) => v.text === m.text)) continue;
        p.vehicles.push({ text: m.text, status: m.data?.status === "removed" ? "removed" : "mentioned", callId, at, quote: m.quote });
      } else if (m.kind === "driver") {
        if (p.drivers.some((v) => v.text === m.text && v.callId === callId)) continue;
        p.drivers.push({ text: m.text, callId, at, quote: m.quote });
      } else if (m.kind === "life_event") {
        if (p.lifeEvents.some((v) => v.text === m.text && v.callId === callId)) continue;
        p.lifeEvents.push({ text: m.text, callId, at, quote: m.quote });
      } else if (m.kind === "quote") {
        const id = `q-${safe(callId)}-${slug(m.text).slice(0, 30)}`;
        const path = join(this.customerDir(p.id), "quotes", `${id}.json`);
        if (existsSync(path)) continue;
        mkdirSync(join(this.customerDir(p.id), "quotes"), { recursive: true });
        const rec: QuoteRecord = {
          schema: "amor.quote/1",
          id,
          customerId: p.id,
          callId,
          at,
          carrier: m.data?.carrier ?? null,
          premium: m.data?.premium ?? null,
          period: m.data?.period ?? null,
          line: m.data?.line ?? null,
          saidBy: (m.data?.said_by as QuoteRecord["saidBy"]) ?? null,
          status: "discussed",
          quote: m.quote,
        };
        writeJson(path, rec);
        events.push({ at, type: "quote", callId, text: m.text, data: { quoteId: id } });
        continue;
      }
      events.push({ at, type: "mention", callId, text: `${m.kind.replace("_", " ")}: ${m.text}`, data: { quote: m.quote } });
    }
    return events;
  }

  // ——— calls ———

  /**
   * The call ended: keep its transcript, the CRM record as read, and what was
   * heard, and attach it to the customer. Safe to call twice for the same call.
   */
  recordCall(c: CallCapture): { callId: string; dir: string; customerId: string | null } {
    this.ensureRoot();
    const existing = this.findCallDir(c.callId);
    const dir = existing ?? this.callDir(c.callId, c.endedAt);
    mkdirSync(dir, { recursive: true });
    const prior = readJson<CallFile>(join(dir, "call.json"));

    // Attach to a customer only when Amor knows who it was (CRM record or a heard name).
    let profile: CustomerProfile | null = prior?.customerId ? this.readProfile(prior.customerId) : null;
    if (!profile) profile = this.findCustomer({ crmRecordUrl: c.customer.crmRecordUrl, phone: c.phone, name: c.customer.name });
    if (!profile && (c.customer.crmRecordUrl || c.customer.name)) profile = this.newProfile(c.customer.name, c.phone);

    const call: CallFile = {
      schema: "amor.call/1",
      callId: c.callId,
      customerId: profile?.id ?? null,
      startedAt: c.startedAt,
      endedAt: c.endedAt,
      durationSec: c.durationSec,
      direction: c.direction,
      phone: c.phone,
      customerName: c.customer.name,
      crmRecordUrl: c.customer.crmRecordUrl,
      crmHost: c.crmHost,
      saved: prior?.saved ?? null,
    };
    writeJson(join(dir, "call.json"), call);
    writeJson(join(dir, "transcript.json"), { schema: "amor.transcript/1", callId: c.callId, entries: c.transcript });
    if (c.crmRecord) writeJson(join(dir, "crm-before.json"), { schema: "amor.crm-record/1", readAt: c.endedAt, record: c.crmRecord });
    if (!prior) {
      appendJsonl(join(dir, "facts.jsonl"), [
        ...c.heardChanges.map((ch) => ({ kind: "change", field: ch.label, slot: ch.slot, crmValue: ch.crmValue, value: ch.value, quote: ch.quote })),
        ...c.mentions.map((m) => ({ kind: m.kind, text: m.text, quote: m.quote, data: m.data ?? null })),
      ]);
    }

    if (profile) {
      const at = c.endedAt;
      const events: TimelineEvent[] = [];
      if (c.customer.name && !profile.name) profile.name = c.customer.name;
      if (c.phone && !profile.phones.some((x) => tail10(x) === tail10(c.phone))) profile.phones.push(c.phone);
      if (c.crmRecord) {
        profile.crm = { recordUrl: c.crmRecord.url, host: c.crmHost, fields: c.crmRecord.fields, readAt: at };
        if (c.crmRecord.name) profile.name = c.crmRecord.name;
        for (const f of c.crmRecord.fields) {
          const key = factKeyOf(f.label);
          if (key && key !== "phone") setFact(profile, key, { value: f.value, source: "crm", seenAt: at, callId: c.callId });
        }
        if (c.crmRecord.email && !profile.facts.email) setFact(profile, "email", { value: c.crmRecord.email, source: "crm", seenAt: at, callId: c.callId });
      } else if (c.customer.crmRecordUrl && !profile.crm.recordUrl) {
        profile.crm.recordUrl = c.customer.crmRecordUrl;
      }
      if (!profile.calls.some((x) => x.callId === c.callId)) {
        profile.calls.push({ callId: c.callId, at, durationSec: c.durationSec, direction: c.direction, summary: null });
        events.push({ at, type: "call", callId: c.callId, text: `${c.direction === "inbound" ? "Inbound" : "Outbound"} call${c.durationSec != null ? `, ${fmtDur(c.durationSec)}` : ""}` });
        events.push(...this.addMentions(profile, c.mentions, c.callId, at));
      }
      this.saveProfile(profile, events);
    }
    return { callId: c.callId, dir, customerId: profile?.id ?? null };
  }

  /** The broker saved at hang-up (or kept it in Amor only): record it and learn from it. */
  saveOutcome(o: CallOutcome): { customerId: string | null; dir: string | null } {
    this.ensureRoot();
    const dir = this.findCallDir(o.callId);
    if (!dir) throw new Error(`No call ${o.callId} in Amor's data folder.`);
    writeJson(join(dir, "save.json"), { schema: "amor.save/1", ...o });
    const call = readJson<CallFile>(join(dir, "call.json"));
    if (!call) return { customerId: null, dir };

    let profile = call.customerId ? this.readProfile(call.customerId) : null;
    if (!profile) profile = this.findCustomer({ crmRecordUrl: o.customer.crmRecordUrl, phone: call.phone, name: o.customer.name });
    if (!profile) profile = this.newProfile(o.customer.name, call.phone);
    call.customerId = profile.id;
    call.saved = o.kind;
    if (o.customer.crmRecordUrl) call.crmRecordUrl = o.customer.crmRecordUrl;
    if (o.customer.name) call.customerName = o.customer.name;
    writeJson(join(dir, "call.json"), call);

    const at = o.savedAt;
    const events: TimelineEvent[] = [];
    if (o.customer.name) profile.name = o.customer.name;
    if (o.customer.crmRecordUrl) profile.crm.recordUrl = o.customer.crmRecordUrl;
    if (call.phone && !profile.phones.some((x) => tail10(x) === tail10(call.phone))) profile.phones.push(call.phone);
    if (!profile.calls.some((x) => x.callId === o.callId)) {
      profile.calls.push({ callId: o.callId, at: call.endedAt, durationSec: call.durationSec, direction: call.direction, summary: null });
      events.push({ at: call.endedAt, type: "call", callId: o.callId, text: "Call" });
    }

    if (o.kind === "new_client") {
      for (const f of o.createdFields ?? []) {
        const key = factKeyOf(f.label);
        if (key && key !== "phone") setFact(profile, key, { value: f.value, source: "broker", seenAt: at, callId: o.callId });
      }
      events.push({ at, type: "new_client", callId: o.callId, text: `Created in the CRM${o.customer.crmRecordUrl ? ` (${o.customer.crmRecordUrl})` : ""}` });
    }

    const kept = o.changes.filter((c) => c.include);
    const fieldsOk = !o.crm || o.crm.fields.status === "done" || o.kind === "memory_only";
    for (const c of kept) {
      setFact(profile, changeFactKey(c), { value: c.value, source: c.source === "edited" ? "broker" : "call", seenAt: at, callId: o.callId, quote: c.quote });
    }
    if (kept.length) {
      events.push({
        at,
        type: "crm_update",
        callId: o.callId,
        text: `${fieldsOk && o.kind !== "memory_only" ? "Updated in the CRM" : "Kept in Amor (not in the CRM)"}: ${kept.map((c) => `${c.label} → ${c.value}`).join("; ")}`,
        data: { crm: o.crm?.fields ?? null },
      });
    }
    // Mentions the broker saw at hang-up (recordCall already kept those heard then).
    events.push(...this.addMentions(profile, o.mentions, o.callId, at));
    if (o.note) {
      const entry = profile.calls.find((x) => x.callId === o.callId);
      const summary = o.note.split("\n").slice(1).join(" ").trim() || o.note.split("\n")[0];
      if (entry) entry.summary = summary;
      events.push({ at, type: "note", callId: o.callId, text: o.note, data: { crm: o.crm?.note ?? null } });
    }
    if (o.followUp) {
      profile.followUps.push({
        title: o.followUp.title,
        due: o.followUp.due,
        status: "open",
        callId: o.callId,
        createdAt: at,
        inCrm: o.crm?.task.status === "done",
      });
      events.push({ at, type: "follow_up", callId: o.callId, text: `${o.followUp.title}${o.followUp.due ? ` (due ${o.followUp.due})` : ""}`, data: { crm: o.crm?.task ?? null } });
    }
    this.saveProfile(profile, events);
    return { customerId: profile.id, dir };
  }

  // ——— reading it back ———

  /** What Amor knows about this caller, for the call screen and the model. */
  customerContext(q: { crmRecordUrl?: string | null; phone?: string | null; name?: string | null }): CustomerContext | null {
    const p = this.findCustomer(q);
    if (!p) return null;
    const last = [...p.calls].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
    let memory = "";
    try {
      memory = readFileSync(join(this.customerDir(p.id), "memory.md"), "utf8");
    } catch {
      memory = this.renderMemory(p);
    }
    return {
      customerId: p.id,
      name: p.name,
      memory,
      lastCall: last ? { at: last.at, summary: last.summary } : null,
      openFollowUps: p.followUps.filter((f) => f.status === "open").map((f) => ({ title: f.title, due: f.due })),
      folder: this.customerDir(p.id),
    };
  }

  /** The short summary a model reads before the next call. Rebuilt on every change. */
  renderMemory(p: CustomerProfile): string {
    const lines: string[] = [];
    lines.push(`# ${p.name ?? "Unknown caller"}`);
    const meta = [p.phones.length ? `Phone ${p.phones.join(", ")}` : null, p.crm.recordUrl ? `CRM ${p.crm.recordUrl}` : null].filter(Boolean);
    if (meta.length) lines.push("", meta.join(" · "));
    const facts = Object.entries(p.facts);
    if (facts.length) {
      lines.push("", "## Known facts");
      for (const [k, f] of facts) lines.push(`- ${FACT_LABEL[k] ?? k}: ${f.value} (${f.source}, ${fmtDate(f.seenAt)})`);
    }
    const open = p.followUps.filter((f) => f.status === "open");
    if (open.length) {
      lines.push("", "## Open follow-ups");
      for (const f of open) lines.push(`- ${f.title}${f.due ? ` (due ${f.due})` : ""}`);
    }
    if (p.vehicles.length || p.drivers.length) {
      lines.push("", "## Vehicles and drivers mentioned");
      for (const v of p.vehicles) lines.push(`- ${v.text} (${fmtDate(v.at)})`);
      for (const d of p.drivers) lines.push(`- ${d.text} (${fmtDate(d.at)})`);
    }
    const quotes = this.readQuotes(p.id).slice(0, 5);
    if (quotes.length) {
      lines.push("", "## Quotes discussed");
      for (const q of quotes) {
        lines.push(`- ${fmtDate(q.at)}: ${q.carrier ?? "?"} $${q.premium && !Number.isNaN(Number(q.premium)) ? Number(q.premium).toLocaleString("en-US") : (q.premium ?? "?")}${q.period ? ` / ${q.period}` : ""}${q.line ? ` (${q.line})` : ""}`);
      }
    }
    if (p.lifeEvents.length) {
      lines.push("", "## Life events");
      for (const e of p.lifeEvents.slice(-5)) lines.push(`- ${e.text} (${fmtDate(e.at)}): "${e.quote}"`);
    }
    const calls = [...p.calls].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
    if (calls.length) {
      lines.push("", "## Recent calls");
      for (const c of calls) lines.push(`- ${fmtDate(c.at)}${c.durationSec != null ? ` (${fmtDur(c.durationSec)})` : ""}${c.summary ? `: ${c.summary}` : ""}`);
    }
    return `${lines.join("\n")}\n`;
  }

  /** Timeline, newest first (for tests and a later screen). */
  timeline(customerId: string): TimelineEvent[] {
    return this.readTimeline(customerId).reverse();
  }

  quotes(customerId: string): QuoteRecord[] {
    return this.readQuotes(customerId);
  }
}
