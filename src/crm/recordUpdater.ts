/**
 * Save the call back into an existing CRM record, CRM-agnostic like the lookup
 * and the new-client flow. Runs only after the broker pressed Save in Amor:
 *
 *  1. fields: open the record's Edit form, change only the ticked fields, save;
 *  2. task:   "New task" / "Add follow-up", fill the title and due date, save;
 *  3. note:   the record's note box (or "Add note"), type the call note, save.
 *
 * Each part reports done / not_found / failed on its own: a CRM without tasks
 * still gets its fields and note. Never deletes anything.
 */
import { settlePage, summarizeRecord, type CrmRecordSummary, type PageDriver } from "./lookupRunner";
import type { PageForm, PageFormField, PageRecord } from "./pageAgent";
import { matchOption, parseDate, slotOf, type FillValue } from "./newContact";
import { splitAddress, type ChangeSlot, type FollowUp } from "./callChanges";
import type { PartResult } from "../memory/types";

export type RecordChange = { slot: ChangeSlot; label: string; value: string };

export type UpdateRecordRequest = {
  recordUrl: string;
  name: string;
  changes: RecordChange[];
  note: string | null;
  task: FollowUp | null;
};

export type UpdateRecordResult = {
  fields: PartResult & { written: string[] };
  note: PartResult;
  task: PartResult;
  record: CrmRecordSummary | null;
  ms: number;
};

const NOTE_RE = "note|comment|activity|log|message|details|description|body";
const TITLE_RE = /title|subject|task|summary|what|description|name/i;
const DUE_RE = /due|date|when|deadline|remind/i;

const pad = (n: number) => String(n).padStart(2, "0");
const cleanLabel = (s: string) => s.toLowerCase().replace(/[*:]/g, "").replace(/\s+/g, " ").trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A value in the form field's own format (date inputs, select choices). */
function formatFor(f: PageFormField, value: string): string | null {
  if (f.kind === "date" || slotOf(f.label) === "dob") {
    const d = parseDate(value);
    if (d) return f.kind === "date" ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : `${pad(d.m)}/${pad(d.d)}/${d.y}`;
  }
  if (f.kind === "select") return matchOption(value, f.options);
  return value;
}

/** Which edit-form fields take each change. A combined address splits when the form has separate parts. */
export function planFieldValues(form: PageFormField[], changes: RecordChange[]): { values: FillValue[]; written: string[]; unmatched: string[] } {
  const values: FillValue[] = [];
  const written: string[] = [];
  const unmatched: string[] = [];
  const used = new Set<string>();
  const bySlot = (slot: string) => form.find((f) => !used.has(f.selector) && slotOf(f.label) === slot);
  const put = (f: PageFormField, value: string, label: string) => {
    const v = formatFor(f, value);
    if (v == null) return false;
    used.add(f.selector);
    values.push({ selector: f.selector, value: v, kind: f.kind });
    written.push(label);
    return true;
  };
  for (const c of changes) {
    const exact = form.find((f) => !used.has(f.selector) && cleanLabel(f.label) === cleanLabel(c.label));
    const target = exact ?? bySlot(c.slot);
    const hasParts = c.slot === "street" && /,/.test(c.value) && (bySlot("city") || bySlot("zip"));
    if (target && !hasParts) {
      if (!put(target, c.value, c.label)) unmatched.push(c.label);
      continue;
    }
    if (c.slot === "street") {
      // "4410 Palm Avenue, Miami, FL 33137" into Street / City / State / ZIP.
      const parts = splitAddress(c.value);
      let any = false;
      for (const [slot, v] of [["street", parts.street], ["city", parts.city], ["state", parts.state], ["zip", parts.zip]] as const) {
        const f = v ? bySlot(slot) : null;
        if (f && v && put(f, v, `${c.label} (${f.label})`)) any = true;
      }
      if (!any) unmatched.push(c.label);
      continue;
    }
    unmatched.push(c.label);
  }
  return { values, written, unmatched };
}

export async function updateRecordInCrm(driver: PageDriver, req: UpdateRecordRequest): Promise<UpdateRecordResult> {
  const t0 = Date.now();
  const run = async <T>(cmd: Parameters<PageDriver["run"]>[0]) => (await driver.run(cmd)) as T;
  const goRecord = async () => {
    if (driver.currentUrl() !== req.recordUrl) await driver.load(req.recordUrl);
    else await driver.waitForLoad(3000);
    await settlePage(driver);
  };
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Fill, press the form's save button, and report what the CRM said. */
  const fillAndSubmit = async (values: FillValue[], want: string): Promise<PartResult> => {
    const filled = await run<Array<{ selector: string; ok: boolean }>>({ op: "fillForm", values });
    const bad = filled.filter((f) => !f.ok);
    if (bad.length) return { status: "failed", message: `Couldn't type into ${bad.length} field${bad.length === 1 ? "" : "s"} of your CRM's form.` };
    const pressed = await run<{ ok: boolean }>({ op: "submitForm", want });
    if (!pressed?.ok) return { status: "failed", message: "Couldn't find the form's Save button in your CRM." };
    await settlePage(driver);
    await pause(300);
    const after = await run<PageForm>({ op: "readForm", want });
    const still = after.found && values.every((v) => after.fields.some((f) => f.selector === v.selector));
    if (still && after.errors.length) return { status: "failed", message: `Your CRM didn't accept it: ${after.errors.join(" · ")}` };
    return { status: "done" };
  };

  const result: UpdateRecordResult = {
    fields: { status: "skipped", written: [] },
    note: { status: "skipped" },
    task: { status: "skipped" },
    record: null,
    ms: 0,
  };

  // 1. Fields
  if (req.changes.length) {
    try {
      await goRecord();
      const want = req.changes.map((c) => escapeRe(c.label)).join("|");
      const fits = (f: PageForm) => f.found && planFieldValues(f.fields, req.changes).values.length > 0;
      let form = await run<PageForm>({ op: "readForm", want });
      if (!fits(form)) {
        const clicked = await run<{ ok: boolean }>({ op: "openAction", action: "edit" });
        if (clicked?.ok) {
          await settlePage(driver);
          form = await run<PageForm>({ op: "readForm", want });
          if (!fits(form)) {
            await pause(500);
            form = await run<PageForm>({ op: "readForm", want });
          }
        }
      }
      if (!fits(form)) {
        result.fields = { status: "not_found", written: [], message: "Couldn't find an Edit form on this record in your CRM." };
      } else {
        const plan = planFieldValues(form.fields, req.changes);
        const part = await fillAndSubmit(plan.values, want);
        result.fields = {
          ...part,
          written: part.status === "done" ? plan.written : [],
          message:
            part.status === "done" && plan.unmatched.length
              ? `Your CRM's form has no field for ${plan.unmatched.join(", ")}; it's in the call note.`
              : (part.message ?? null),
        };
      }
    } catch (err) {
      result.fields = { status: "failed", written: [], message: err instanceof Error ? err.message : String(err) };
    }
  }

  // 2. Follow-up task
  if (req.task?.title) {
    try {
      await goRecord();
      const clicked = await run<{ ok: boolean }>({ op: "openAction", action: "task" });
      if (!clicked?.ok) {
        result.task = { status: "not_found", message: "Your CRM has no task button on this record; the follow-up is in the call note." };
      } else {
        await settlePage(driver);
        let form = await run<PageForm>({ op: "readForm", want: TITLE_RE.source });
        if (!form.found) {
          await pause(500);
          form = await run<PageForm>({ op: "readForm", want: TITLE_RE.source });
        }
        const title = form.fields.find((f) => f.kind !== "date" && f.kind !== "select" && TITLE_RE.test(f.label)) ?? form.fields.find((f) => f.kind === "text" || f.kind === "textarea");
        if (!form.found || !title) {
          result.task = { status: "not_found", message: "Couldn't read your CRM's task form; the follow-up is in the call note." };
        } else {
          const values: FillValue[] = [{ selector: title.selector, value: req.task.title, kind: title.kind }];
          const due = form.fields.find((f) => f !== title && (f.kind === "date" || DUE_RE.test(f.label)));
          if (due && req.task.due) {
            const v = formatFor(due, req.task.due);
            if (v) values.push({ selector: due.selector, value: v, kind: due.kind });
          }
          result.task = await fillAndSubmit(values, TITLE_RE.source);
        }
      }
    } catch (err) {
      result.task = { status: "failed", message: err instanceof Error ? err.message : String(err) };
    }
  }

  // 3. Call note
  if (req.note?.trim()) {
    try {
      await goRecord();
      const box = (f: PageForm) => f.fields.find((x) => x.kind === "textarea" && new RegExp(NOTE_RE, "i").test(x.label)) ?? f.fields.find((x) => x.kind === "textarea");
      let form = await run<PageForm>({ op: "readForm", want: NOTE_RE });
      if (!form.found || !box(form)) {
        const clicked = await run<{ ok: boolean }>({ op: "openAction", action: "note" });
        if (clicked?.ok) {
          await settlePage(driver);
          form = await run<PageForm>({ op: "readForm", want: NOTE_RE });
        }
      }
      const target = form.found ? box(form) : null;
      if (!target) {
        result.note = { status: "not_found", message: "Couldn't find where notes go on this record in your CRM. The note is kept in Amor." };
      } else {
        result.note = await fillAndSubmit([{ selector: target.selector, value: req.note.trim(), kind: "textarea" }], NOTE_RE);
      }
    } catch (err) {
      result.note = { status: "failed", message: err instanceof Error ? err.message : String(err) };
    }
  }

  // Read the record back, as the CRM has it now.
  try {
    await goRecord();
    result.record = summarizeRecord(await run<PageRecord>({ op: "record" }), req.name);
  } catch {
    result.record = null;
  }
  result.ms = Date.now() - t0;
  return result;
}
