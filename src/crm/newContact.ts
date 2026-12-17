/**
 * New client from a call (I-21): when the caller isn't in the CRM by phone or by
 * the name heard on the call, Amor reads the CRM's own "New contact" form and
 * keeps a draft in Amor that fills in from the call. Nothing is written to the
 * CRM until the broker presses Save.
 *
 * Pure functions, shared by the session hook, the call screen and tests. Which
 * fields exist and which are required comes from the CRM's form, never from a
 * list kept per CRM.
 */

export type FormFieldKind = "text" | "email" | "tel" | "date" | "number" | "select" | "textarea";

/** One fillable field of the CRM's New contact form, as the page agent read it. */
export type CrmFormField = {
  selector: string;
  label: string;
  required: boolean;
  kind: FormFieldKind;
  /** Choices of a <select>, placeholder entries left out. */
  options: string[];
  /** What the form already holds (a select's preselected choice): the CRM saves it if Amor leaves the field alone. */
  defaultValue?: string | null;
  /** Meaning, when the model (or rules) already read the form. */
  slot?: FieldSlot;
  /** Who says the broker needs it: the CRM's own mark, the model reading the form, or Amor's basics. */
  requiredBy?: "crm" | "model" | "amor";
  /** A short question the broker can ask for it (from the model). */
  question?: string | null;
};

/** What a field means, guessed from its label so values heard on the call can land in it. */
export type FieldSlot =
  | "first_name"
  | "last_name"
  | "full_name"
  | "phone"
  | "email"
  | "dob"
  | "zip"
  | "street"
  | "city"
  | "state"
  | "line"
  | "other";

export function slotOf(label: string): FieldSlot {
  const l = label.toLowerCase().replace(/[*:]/g, " ").replace(/\s+/g, " ").trim();
  if (/first ?name|given name|^first$/.test(l)) return "first_name";
  if (/last ?name|surname|family name|^last$/.test(l)) return "last_name";
  if (/^(full |contact |client |customer |insured |legal )?name$/.test(l)) return "full_name";
  if (/e-?mail/.test(l)) return "email";
  if (/phone|mobile|cell|telephone|^tel$/.test(l)) return "phone";
  if (/birth|^dob$|birthday/.test(l)) return "dob";
  if (/zip|postal/.test(l)) return "zip";
  if (/street|address( line)? ?1?$|^address$|mailing address/.test(l)) return "street";
  if (/^city$|town/.test(l)) return "city";
  if (/^state$|province|^state\b/.test(l)) return "state";
  if (/line of business|^lob$|^lines?$|coverage|^product|policy type|insurance type|interested in|^type$/.test(l)) return "line";
  return "other";
}

export type DraftSource = "heard" | "dialed" | "edited";

export type DraftField = CrmFormField & {
  key: string;
  slot: FieldSlot;
  value: string | null;
  source: DraftSource | null;
  /** Call clock when the value was heard ("00:12"), or null. */
  heardAt: string | null;
};

export type NewClientStatus = "reading_form" | "collecting" | "saving" | "saved" | "no_form" | "signed_out" | "failed";

export type NewClientDraft = {
  callId: string;
  phone: string;
  status: NewClientStatus;
  fields: DraftField[];
  formUrl: string | null;
  /** Why the form couldn't be read or the save failed (shown to the broker). */
  message: string | null;
  recordUrl: string | null;
  recordName: string | null;
  /** Keys that just got a value (the row flashes once). */
  fresh: string[];
};

export function startingDraft(callId: string, phone: string): NewClientDraft {
  return { callId, phone, status: "reading_form", fields: [], formUrl: null, message: null, recordUrl: null, recordName: null, fresh: [] };
}

/** The draft once the CRM's form has been read: the dialed number goes in right away. */
export function draftFromForm(prev: NewClientDraft, form: { fields: CrmFormField[]; url: string }, displayPhone: string): NewClientDraft {
  // Which fields to ask for was decided when the form was read (model or rules,
  // see formInterpreter.ts); here only the meaning falls back to the label.
  const fields: DraftField[] = form.fields.map((f) => {
    const slot = f.slot ?? slotOf(f.label);
    const phone = slot === "phone" ? displayPhone : null;
    return { ...f, key: f.selector, slot, value: phone, source: phone ? "dialed" : null, heardAt: null };
  });
  return {
    ...prev,
    status: "collecting",
    fields,
    formUrl: form.url,
    message: null,
    fresh: fields.filter((f) => f.value).map((f) => f.key),
  };
}

/**
 * Put values heard on the call into the draft. A field the broker edited keeps
 * the broker's value; a field already heard keeps its first value (the agent
 * doesn't flip-flop). Returns the same object when nothing changed.
 */
export function applyHeard(draft: NewClientDraft, heard: Record<string, string>, at: string): NewClientDraft {
  if (draft.status !== "collecting") return draft;
  const fresh: string[] = [];
  const fields = draft.fields.map((f) => {
    const v = heard[f.key];
    if (!v || f.value) return f;
    fresh.push(f.key);
    return { ...f, value: v, source: "heard" as const, heardAt: at };
  });
  if (fresh.length === 0) return draft;
  return { ...draft, fields, fresh };
}

/** The broker corrected (or typed) a value. An empty value clears the field. */
export function editDraftField(draft: NewClientDraft, key: string, value: string): NewClientDraft {
  const v = value.trim();
  return {
    ...draft,
    fields: draft.fields.map((f) =>
      f.key === key ? { ...f, value: v || null, source: v ? "edited" : null, heardAt: v ? f.heardAt : null } : f,
    ),
    fresh: v ? [key] : [],
  };
}

export function requiredFields(draft: NewClientDraft): DraftField[] {
  return draft.fields.filter((f) => f.required);
}

export function missingRequired(draft: NewClientDraft): DraftField[] {
  return requiredFields(draft).filter((f) => !f.value);
}

export function canSave(draft: NewClientDraft): boolean {
  return draft.status === "collecting" && draft.fields.length > 0 && missingRequired(draft).length === 0;
}

export function draftName(draft: NewClientDraft): string | null {
  const get = (s: FieldSlot) => draft.fields.find((f) => f.slot === s)?.value ?? null;
  const full = get("full_name");
  if (full) return full;
  const name = [get("first_name"), get("last_name")].filter(Boolean).join(" ");
  return name || null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "May 14, 1990" / "05/14/1990" / "1990-05-14" → { y, m, d }. */
export function parseDate(s: string): { y: number; m: number; d: number } | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return { y: +m[3], m: +m[1], d: +m[2] };
  m = t.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (m) {
    const mi = MONTHS.findIndex((x) => x.startsWith(m![1].toLowerCase().slice(0, 3)));
    if (mi >= 0) return { y: +m[3], m: mi + 1, d: +m[2] };
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A select option that says the same thing as the value ("Auto" → "Personal Auto", "Texas" → "TX"). */
export function matchOption(value: string, options: string[]): string | null {
  const v = value.trim().toLowerCase();
  if (!v) return null;
  const exact = options.find((o) => o.trim().toLowerCase() === v);
  if (exact) return exact;
  const word = new RegExp(`\\b${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  const contains = options.filter((o) => word.test(o));
  if (contains.length === 1) return contains[0];
  const abbr = US_STATES.find(([name, code]) => name.toLowerCase() === v || code.toLowerCase() === v);
  if (abbr) return options.find((o) => [abbr[0], abbr[1]].some((x) => o.trim().toLowerCase() === x.toLowerCase())) ?? null;
  return contains[0] ?? null;
}

export type FillValue = { selector: string; value: string; kind: FormFieldKind };

/** Values to type into the CRM's form, in the form's own order and formats. */
export function valuesForCrm(draft: NewClientDraft): FillValue[] {
  const out: FillValue[] = [];
  for (const f of draft.fields) {
    if (!f.value) continue;
    let value = f.value;
    if (f.kind === "date" || f.slot === "dob") {
      const d = parseDate(value);
      if (d) value = f.kind === "date" ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : `${pad(d.m)}/${pad(d.d)}/${d.y}`;
    }
    if (f.kind === "select") {
      const opt = matchOption(value, f.options);
      if (!opt) continue;
      value = opt;
    }
    out.push({ selector: f.selector, value, kind: f.kind });
  }
  return out;
}

export const US_STATES: Array<[string, string]> = [
  ["Alabama", "AL"], ["Alaska", "AK"], ["Arizona", "AZ"], ["Arkansas", "AR"], ["California", "CA"], ["Colorado", "CO"],
  ["Connecticut", "CT"], ["Delaware", "DE"], ["Florida", "FL"], ["Georgia", "GA"], ["Hawaii", "HI"], ["Idaho", "ID"],
  ["Illinois", "IL"], ["Indiana", "IN"], ["Iowa", "IA"], ["Kansas", "KS"], ["Kentucky", "KY"], ["Louisiana", "LA"],
  ["Maine", "ME"], ["Maryland", "MD"], ["Massachusetts", "MA"], ["Michigan", "MI"], ["Minnesota", "MN"],
  ["Mississippi", "MS"], ["Missouri", "MO"], ["Montana", "MT"], ["Nebraska", "NE"], ["Nevada", "NV"],
  ["New Hampshire", "NH"], ["New Jersey", "NJ"], ["New Mexico", "NM"], ["New York", "NY"], ["North Carolina", "NC"],
  ["North Dakota", "ND"], ["Ohio", "OH"], ["Oklahoma", "OK"], ["Oregon", "OR"], ["Pennsylvania", "PA"],
  ["Rhode Island", "RI"], ["South Carolina", "SC"], ["South Dakota", "SD"], ["Tennessee", "TN"], ["Texas", "TX"],
  ["Utah", "UT"], ["Vermont", "VT"], ["Virginia", "VA"], ["Washington", "WA"], ["West Virginia", "WV"],
  ["Wisconsin", "WI"], ["Wyoming", "WY"],
];
