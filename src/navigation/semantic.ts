/**
 * Page intelligence: map business concepts to whatever an application calls them.
 *
 * "First Name", "Given Name", "Applicant First Name" and "Insured First Name" are
 * the same concept. Mapping is deterministic and local; a model is only asked
 * about fields this table can't place (adaptive strategy).
 */
import type { ElementInfo } from "./types";

export type Concept = {
  id: string;
  /** Label words that mean this concept. Lowercase, no punctuation. */
  synonyms: string[];
  /** Words that must NOT be present (e.g. "first" for last_name). */
  not?: string[];
  roles?: string[];
  /** Sensitive concepts are never filled by Amor. */
  sensitive?: boolean;
};

export const CONCEPTS: Concept[] = [
  { id: "first_name", synonyms: ["first name", "given name", "first", "fname", "forename", "applicant first name", "insured first name", "primary first name", "nome"], not: ["last", "middle"] },
  { id: "last_name", synonyms: ["last name", "surname", "family name", "last", "lname", "applicant last name", "insured last name", "primary last name", "sobrenome"], not: ["first", "middle"] },
  { id: "middle_name", synonyms: ["middle name", "middle initial", "mi"] },
  { id: "full_name", synonyms: ["full name", "name", "insured name", "named insured", "applicant name", "customer name", "client name", "contact name"], not: ["first", "last", "middle", "user", "company", "business", "carrier", "agent", "producer"] },
  { id: "phone", synonyms: ["phone", "phone number", "telephone", "mobile", "mobile phone", "cell", "cell phone", "primary phone", "contact phone", "home phone", "tel", "telefone"], not: ["work", "fax", "alternate", "secondary"] },
  { id: "email", synonyms: ["email", "e mail", "email address", "e mail address", "contact email"] },
  { id: "date_of_birth", synonyms: ["date of birth", "dob", "birth date", "birthdate", "birthday", "applicant dob", "insured dob", "data de nascimento"] },
  { id: "street", synonyms: ["street", "street address", "address", "address line 1", "address 1", "mailing address", "home address", "residence address"], not: ["email", "2", "line 2", "city", "zip"] },
  { id: "address_line2", synonyms: ["address line 2", "address 2", "apt", "suite", "unit", "apt suite"] },
  { id: "city", synonyms: ["city", "town", "cidade"] },
  { id: "state", synonyms: ["state", "province", "st", "region"], not: ["status", "statement"] },
  { id: "zip", synonyms: ["zip", "zip code", "zipcode", "postal code", "postcode", "cep"] },
  { id: "gender", synonyms: ["gender", "sex"] },
  { id: "marital_status", synonyms: ["marital status", "marital"] },
  { id: "occupation", synonyms: ["occupation", "job", "profession"] },
  { id: "line_of_business", synonyms: ["line of business", "lob", "product", "policy type", "coverage type", "insurance type", "line"] },
  { id: "carrier", synonyms: ["carrier", "insurance company", "insurer", "current carrier", "prior carrier"] },
  { id: "effective_date", synonyms: ["effective date", "effective", "start date", "policy start"] },
  { id: "vehicle_year", synonyms: ["vehicle year", "year", "model year"] },
  { id: "vehicle_make", synonyms: ["make", "vehicle make"] },
  { id: "vehicle_model", synonyms: ["model", "vehicle model"], not: ["year"] },
  { id: "vin", synonyms: ["vin", "vehicle identification number"] },
  { id: "drivers_license", synonyms: ["drivers license", "driver s license", "license number", "dl number", "license #"], sensitive: true },
  { id: "ssn", synonyms: ["ssn", "social security", "social security number"], sensitive: true },
  { id: "notes", synonyms: ["notes", "note", "comments", "comment", "remarks", "description"] },
  { id: "search", synonyms: ["search", "find", "lookup", "quick search", "search contacts", "search clients", "search customers"], roles: ["searchbox", "textbox", "combobox"] },
];

const BY_ID = new Map(CONCEPTS.map((c) => [c.id, c]));

export function conceptById(id: string): Concept | undefined {
  return BY_ID.get(id);
}

export function normLabel(s: string | null | undefined): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[*:?()]/g, " ")
    .replace(/[^a-z0-9# ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Labels to look for when resolving a concept (used by locators). */
export function synonymsFor(conceptId: string): string[] {
  return BY_ID.get(conceptId)?.synonyms ?? [];
}

/** How well a field label means a concept: 0 (not at all) … 100 (exact synonym). */
export function conceptScore(label: string, concept: Concept, extra?: { name?: string; placeholder?: string; type?: string }): number {
  const l = normLabel(label);
  const hints = [l, normLabel(extra?.name?.replace(/[_-]/g, " ")), normLabel(extra?.placeholder)].filter(Boolean);
  if (!hints.length) return 0;
  const words = new Set(hints.join(" ").split(" "));
  if (concept.not?.some((n) => (n.includes(" ") ? hints.some((h) => h.includes(n)) : words.has(n)))) return 0;
  let best = 0;
  for (const h of hints) {
    for (const syn of concept.synonyms) {
      if (h === syn) best = Math.max(best, h === l ? 100 : 85);
      else if (syn.length >= 3 && new RegExp(`(^| )${syn.replace(/ /g, " ")}( |$)`).test(h)) best = Math.max(best, h === l ? 75 : 60);
    }
  }
  // Input types are strong evidence.
  if (extra?.type === "email" && concept.id === "email") best = Math.max(best, 90);
  if (extra?.type === "tel" && concept.id === "phone") best = Math.max(best, 90);
  if (extra?.type === "date" && concept.id === "date_of_birth" && /birth|dob/.test(hints.join(" "))) best = Math.max(best, 95);
  return best;
}

export type FieldMapping = {
  concept: string;
  ref: string;
  label: string;
  role: string;
  css?: string;
  score: number;
};

/**
 * Map the page's fields to the concepts the request has inputs for.
 * Each field gets at most one concept and each concept at most one field
 * (greedy by score). Returns what's mapped and which inputs found no field.
 */
export function mapFields(
  elements: ElementInfo[],
  inputConcepts: string[],
): { mapped: FieldMapping[]; unmapped: string[]; ambiguous: string[] } {
  const fields = elements.filter((e) => /textbox|combobox|searchbox|checkbox|radio|switch/.test(e.role) && e.enabled);
  const pairs: FieldMapping[] = [];
  for (const id of inputConcepts) {
    const c = BY_ID.get(id);
    if (!c) continue;
    for (const f of fields) {
      if (c.roles && !c.roles.includes(f.role)) continue;
      const score = conceptScore(f.label, c, { name: f.name, placeholder: f.placeholder, type: f.type });
      if (score >= 55) pairs.push({ concept: id, ref: f.ref, label: f.label, role: f.role, css: f.css, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const usedField = new Set<string>();
  const usedConcept = new Set<string>();
  const mapped: FieldMapping[] = [];
  const ambiguous: string[] = [];
  for (const p of pairs) {
    if (usedField.has(p.ref) || usedConcept.has(p.concept)) continue;
    const rival = pairs.find((q) => q !== p && q.concept === p.concept && !usedField.has(q.ref) && q.score === p.score);
    if (rival && p.concept !== "search") ambiguous.push(p.concept);
    usedField.add(p.ref);
    usedConcept.add(p.concept);
    mapped.push(p);
  }
  const unmapped = inputConcepts.filter((id) => !usedConcept.has(id));
  return { mapped, unmapped, ambiguous };
}

/** full_name ⇄ first/last, so a form asking either way gets filled. */
export function expandInputs(inputs: Record<string, string>): Record<string, string> {
  const out = { ...inputs };
  if (!out.full_name && out.first_name && out.last_name) out.full_name = `${out.first_name} ${out.last_name}`;
  if (out.full_name && (!out.first_name || !out.last_name)) {
    const parts = out.full_name.trim().split(/\s+/);
    if (parts.length >= 2) {
      out.first_name ||= parts[0];
      out.last_name ||= parts[parts.length - 1];
    }
  }
  return out;
}

export function isSensitiveConcept(id: string): boolean {
  return Boolean(BY_ID.get(id)?.sensitive);
}
