/**
 * New client in any web CRM (I-21), CRM-agnostic like the caller lookup:
 *
 *  1. openNewContactForm: open the CRM's "New contact" form and read which
 *     fields it has and which are required. Nothing is typed.
 *  2. createContactInCrm: only after the broker pressed Save in Amor, fill the
 *     form with the draft's values, press the CRM's own Create / Save button and
 *     read the new record back.
 *
 * Talks to the page only through a PageDriver, so it runs in Electron's CRM view
 * and in Playwright tests alike.
 */
import { settlePage, summarizeRecord, withinCrm, type CrmRecordSummary, type PageDriver } from "./lookupRunner";
import type { PageForm, PageNavLink, PageProbe, PageRecord } from "./pageAgent";
import { slotOf, type CrmFormField, type FillValue } from "./newContact";
import { interpretByRules } from "./formInterpreter";

export type NewContactFormResult =
  | { status: "ok"; fields: CrmFormField[]; url: string; ms: number; readBy?: "model" | "rules" }
  | { status: "no_form" | "signed_out"; url: string; ms: number }
  | { status: "error"; message: string; ms: number };

export type CreateContactResult =
  | { status: "created"; record: CrmRecordSummary; ms: number }
  | { status: "rejected"; errors: string[]; ms: number }
  | { status: "error"; message: string; ms: number };

const isContactForm = (f: PageForm) =>
  f.found && f.fields.length >= 2 && f.fields.some((x) => ["first_name", "last_name", "full_name"].includes(slotOf(x.label)));

const toFields = (f: PageForm): CrmFormField[] =>
  f.fields.map(({ selector, label, required, kind, options, value }) => ({
    selector,
    label,
    required,
    kind,
    options,
    // Only a select's preselected choice is a real default; prefilled text is usually a sample.
    defaultValue: kind === "select" && value ? value : null,
  }));

export async function openNewContactForm(driver: PageDriver, baseUrl: string): Promise<NewContactFormResult> {
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  const run = async <T>(cmd: Parameters<PageDriver["run"]>[0]) => (await driver.run(cmd)) as T;
  try {
    if (!withinCrm(driver.currentUrl(), baseUrl)) await driver.load(baseUrl);
    else await driver.waitForLoad(3000);
    const probe = await run<PageProbe>({ op: "probe" });
    if (probe.signedOut) return { status: "signed_out", url: probe.url, ms: ms() };

    // Already on a New contact form (e.g. the broker opened it)?
    let form = await run<PageForm>({ op: "readForm" });
    if (isContactForm(form)) return { status: "ok", fields: interpretByRules(toFields(form)), url: form.url, ms: ms() };

    const tryButton = async (): Promise<PageForm | null> => {
      const clicked = await run<{ ok: boolean }>({ op: "newContact" });
      if (!clicked?.ok) return null;
      await settlePage(driver);
      let f = await run<PageForm>({ op: "readForm" });
      if (!isContactForm(f)) {
        await new Promise((r) => setTimeout(r, 500));
        f = await run<PageForm>({ op: "readForm" });
      }
      return isContactForm(f) ? f : null;
    };

    form = (await tryButton()) ?? form;
    if (!isContactForm(form)) {
      // The button often lives on the Contacts / Clients page.
      const links = await run<PageNavLink[]>({ op: "nav" });
      for (const link of links.slice(0, 3)) {
        await run({ op: "clickNav", ref: link.ref });
        await settlePage(driver);
        const f = await tryButton();
        if (f) {
          form = f;
          break;
        }
      }
    }
    if (!isContactForm(form)) return { status: "no_form", url: driver.currentUrl(), ms: ms() };
    return { status: "ok", fields: interpretByRules(toFields(form)), url: form.url, ms: ms() };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err), ms: ms() };
  }
}

export async function createContactInCrm(
  driver: PageDriver,
  req: { baseUrl: string; values: FillValue[]; name: string },
): Promise<CreateContactResult> {
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  const run = async <T>(cmd: Parameters<PageDriver["run"]>[0]) => (await driver.run(cmd)) as T;
  try {
    // The form may have been closed while the call went on: open it again.
    let form = await run<PageForm>({ op: "readForm" });
    const has = (f: PageForm) => req.values.every((v) => f.fields.some((x) => x.selector === v.selector));
    if (!isContactForm(form) || !has(form)) {
      const opened = await openNewContactForm(driver, req.baseUrl);
      if (opened.status !== "ok") return { status: "error", message: "Couldn't open your CRM's New contact form again.", ms: ms() };
      form = await run<PageForm>({ op: "readForm" });
      if (!has(form)) return { status: "error", message: "Your CRM's New contact form changed. Check the fields and save again.", ms: ms() };
    }

    const filled = await run<Array<{ selector: string; ok: boolean }>>({ op: "fillForm", values: req.values });
    const failed = filled.filter((f) => !f.ok);
    if (failed.length) {
      return { status: "error", message: `Couldn't type into ${failed.length} field${failed.length === 1 ? "" : "s"} of your CRM's form.`, ms: ms() };
    }
    const before = driver.currentUrl();
    const pressed = await run<{ ok: boolean }>({ op: "submitForm" });
    if (!pressed?.ok) return { status: "error", message: "Couldn't find your CRM's Create / Save button.", ms: ms() };
    await settlePage(driver);
    await new Promise((r) => setTimeout(r, 300));

    // Still on the same form with messages: the CRM refused it.
    const after = await run<PageForm>({ op: "readForm" });
    if (isContactForm(after) && has(after) && after.errors.length > 0) {
      return { status: "rejected", errors: after.errors, ms: ms() };
    }
    const rec = await run<PageRecord>({ op: "record" });
    const record = summarizeRecord(rec, req.name);
    if (driver.currentUrl() === before && isContactForm(after) && has(after)) {
      return { status: "rejected", errors: ["Your CRM kept the form open. Check it in Amor's browser."], ms: ms() };
    }
    return { status: "created", record, ms: ms() };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err), ms: ms() };
  }
}
