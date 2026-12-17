/**
 * What the call screen shows about the CRM lookup, and how a CRM record becomes
 * the customer card. Pure functions, shared by the session hook and tests.
 */
import type { CustomerProfile } from "../api/client";
import type { CrmRecordSummary, LookupResult, LookupStep } from "./lookupRunner";
import { formatUsPhone } from "./phone";

export type CrmLookupStatus =
  | "running"
  | "found"
  | "ambiguous"
  | "not_found"
  | "signed_out"
  | "no_search"
  | "error";

export type CrmLookupSnapshot = {
  callId: string;
  lookupId: string;
  phone: string;
  crmHost: string;
  status: CrmLookupStatus;
  steps: LookupStep[];
  elapsedMs: number;
  /** Name heard on the call and used for this lookup, if any. */
  heardName: string | null;
  name: string | null;
  basis: "phone+name" | "phone" | "name" | "email" | null;
  recordUrl: string | null;
  /** The record as Amor read it (what the hang-up panel compares the call against). */
  record?: CrmRecordSummary | null;
  /** People who share the number (ambiguous): pick one or wait for a name. */
  candidates: Array<{ title: string; detail: string }>;
  message: string | null;
  /** How the navigation engine did it (only when AMOR_NAV_ENGINE is on). */
  via: string | null;
};

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function startingSnapshot(input: {
  callId: string;
  lookupId: string;
  phone: string;
  crmUrl: string;
  heardName?: string | null;
}): CrmLookupSnapshot {
  return {
    callId: input.callId,
    lookupId: input.lookupId,
    phone: input.phone,
    crmHost: hostOf(input.crmUrl),
    status: "running",
    steps: [],
    elapsedMs: 0,
    heardName: input.heardName ?? null,
    name: null,
    basis: null,
    recordUrl: null,
    candidates: [],
    message: null,
    via: null,
  };
}

/** "Saved workflow · no model" style line for the lookup panel. */
export function engineLine(r: Pick<LookupResult, "engine">): string | null {
  if (!r.engine) return null;
  const how = r.engine.reused ? "saved workflow" : r.engine.strategy === "structured" ? "learned this CRM's search" : (r.engine.strategy ?? "navigator");
  const model = r.engine.llmCalls === 0 ? "no model" : `${r.engine.llmCalls} model call${r.engine.llmCalls === 1 ? "" : "s"}`;
  return `${how} · ${model}`;
}

export function snapshotFromResult(
  prev: CrmLookupSnapshot,
  r: LookupResult & { crmUrl: string },
): CrmLookupSnapshot {
  const base = { ...prev, steps: r.steps, elapsedMs: r.totalMs, crmHost: hostOf(r.crmUrl), via: engineLine(r) };
  switch (r.status) {
    case "found":
      return { ...base, status: "found", name: r.record.name, basis: r.basis, recordUrl: r.record.url, record: r.record, candidates: [], message: null };
    case "ambiguous":
      return {
        ...base,
        status: "ambiguous",
        candidates: r.candidates.slice(0, 4).map((c) => ({ title: c.title, detail: c.phones[0] ?? "" })),
        message: `${r.candidates.length} people in your CRM share this number. Say or pick the customer's name.`,
      };
    case "not_found":
      return {
        ...base,
        status: "not_found",
        message: base.heardName
          ? "Not found by phone, name or email. Amor is starting a new client from the call."
          : "Nobody in your CRM has this number. Amor searches again as soon as it hears their name or email.",
      };
    case "signed_out":
      return { ...base, status: "signed_out", message: "Your CRM signed you out. Sign in once inside Amor and calls will find customers again." };
    case "no_search":
      return { ...base, status: "no_search", message: "Amor couldn't find a search box in your CRM. Open it and show Amor where customers are." };
    case "error":
    default:
      return { ...base, status: "error", message: r.status === "error" ? r.message : "Lookup failed." };
  }
}

/** The customer card for this call, from the CRM record (never invented). */
export function profileFromResult(phone: string, r: LookupResult): CustomerProfile {
  if (r.status !== "found") {
    return {
      phoneNumber: phone,
      fullName: null,
      loadState: r.status === "signed_out" || r.status === "error" || r.status === "no_search" ? "unavailable" : "unknown",
    };
  }
  const rec = r.record;
  const field = (re: RegExp) => rec.fields.find((f) => re.test(f.label))?.value ?? null;
  const notes = [
    field(/most recent note|^notes?$/i),
    rec.dateOfBirth ? `Date of birth ${rec.dateOfBirth}` : null,
    rec.address,
  ].filter(Boolean);
  const status = field(/^status$/i);
  const type = field(/^type$|^lines?$|line of business|^lob$/i);
  const city = field(/^(city|location|town)$/i) ?? cityFromAddress(rec.address);
  const since = field(/since|^created( on)?$|^customer date$/i);
  const summary = [city, since ? `client since ${since}` : null, type].filter(Boolean).join(" · ");
  const shown = /^(name|full name|first name|last name|phone|mobile|e-?mail|type|lines?|line of business|lob|status|city|location|town|address|street|date of birth|dob|birthday)$|note|since|^created/i;
  const policyLike = /polic|renew|coverage|premium|carrier|vehicle|auto|home|life|quote/i;
  const rest = rec.fields.filter((f) => f.value.trim() && !shown.test(f.label.trim()));
  const crmFields = [...rest.filter((f) => policyLike.test(f.label)), ...rest.filter((f) => !policyLike.test(f.label))].slice(0, 4);
  return {
    contactId: rec.url,
    phoneNumber: rec.phone ? formatUsPhone(rec.phone) : phone,
    fullName: rec.name,
    relationshipStatus: type ? type : "existing_customer",
    loadState: "known",
    recordUrl: rec.url,
    notes: notes.length ? notes.join(" · ") : null,
    crmSummary: summary || null,
    crmFields,
    crmNote: field(/most recent note|^notes?$/i),
    pendingActions: status ? [] : null,
  };
}

/** "Homestead, FL" from "204 Sample St, Homestead, FL 33030"; null when the address has no city part. */
function cityFromAddress(address: string | null): string | null {
  if (!address) return null;
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  const state = parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, "");
  return state ? `${parts[parts.length - 2]}, ${state}` : parts[parts.length - 2];
}

/** One line for the Navigator log, with per-step timings (E8 speed evidence). */
export function timingLine(r: LookupResult): string {
  const steps = r.steps
    .filter((s) => s.state !== "skipped")
    .map((s) => `${s.label.toLowerCase()} ${s.ms ?? 0} ms`)
    .join(", ");
  return `CRM lookup ${r.status} in ${r.totalMs} ms${r.query ? ` (searched "${r.query}")` : ""}${steps ? `: ${steps}` : ""}`;
}
