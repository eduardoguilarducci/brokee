/// <reference lib="dom" />
/**
 * Amor's CRM page agent: runs INSIDE the CRM page (any web CRM), reading and
 * driving it through its page structure. No screenshots, no pixels, no model.
 *
 * It is serialized with Function.prototype.toString and injected with
 * webContents.executeJavaScript, so `crmPageAgent` must stay self-contained:
 * no imports, no outer variables, no helpers defined outside its body.
 *
 * Nothing here is specific to one CRM. Search boxes, results and record fields
 * are found by role, label, placeholder and layout patterns common to web apps.
 * Lookups are read only: the agent types into search boxes and clicks results.
 * Writes happen only after the broker pressed Save in Amor: a new contact
 * (I-21: `newContact` / `readForm` open and read the CRM's own form) and the
 * call saved back to an existing record (`openAction` opens its Edit, note or
 * task form). `fillForm` + `submitForm` do the typing and pressing. The agent
 * never deletes anything.
 */

export type PageCommand =
  | { op: "probe" }
  | {
      op: "search";
      query: string;
      /** Selector that worked last time on this CRM (recorded lookup). */
      inputSelector?: string | null;
      /** Digits of the caller's number: lets the agent return as soon as it appears. */
      phoneDigits?: string | null;
      /** Name tokens (lowercase) that also count as an early hit. */
      nameTokens?: string[];
      timeoutMs?: number;
      /** Recorded: this CRM searches on Enter, so don't wait for search-as-you-type. */
      submitWithEnter?: boolean;
      /** The broker is watching: ring the search box (no added delay). */
      visible?: boolean;
    }
  | { op: "collect"; phoneDigits?: string | null; nameTokens?: string[] }
  | { op: "open"; ref: string; visible?: boolean }
  | { op: "record" }
  | { op: "nav" }
  | { op: "clickNav"; ref: string }
  /** Click the CRM's "New contact" / "Add client" button. */
  | { op: "newContact" }
  /**
   * Read the biggest form on the page (or open dialog): its fields and what is required.
   * `want` (a regex source) prefers the form with a field whose label matches it (a note box).
   */
  | { op: "readForm"; want?: string }
  /** On a record page: click its Edit / Add note / New task control (only after the broker pressed Save). */
  | { op: "openAction"; action: "edit" | "note" | "task" }
  | { op: "fillForm"; values: Array<{ selector: string; value: string; kind: string }> }
  /** Press the form's Create / Save button (only after the broker pressed Save in Amor). */
  | { op: "submitForm"; want?: string };

export type PageFormField = {
  selector: string;
  label: string;
  required: boolean;
  kind: "text" | "email" | "tel" | "date" | "number" | "select" | "textarea";
  options: string[];
  value: string;
};

export type PageForm = {
  url: string;
  found: boolean;
  fields: PageFormField[];
  submitText: string | null;
  /** Validation messages showing on the form (after a rejected submit). */
  errors: string[];
};

export type PageSearchInput = { selector: string; label: string; score: number };

export type PageCandidate = {
  ref: string;
  title: string;
  text: string;
  phones: string[];
  href: string | null;
};

export type PageProbe = {
  url: string;
  title: string;
  ready: boolean;
  signedOut: boolean;
  inputs: PageSearchInput[];
};

export type PageSearchResult = {
  url: string;
  inputSelector: string | null;
  /** Typing produced no visible change, so Enter was pressed (page may navigate). */
  pressedEnter: boolean;
  noResultsText: boolean;
  candidates: PageCandidate[];
  ms: number;
  error?: string;
};

export type PageRecord = {
  url: string;
  title: string;
  name: string;
  fields: Array<{ label: string; value: string }>;
  phones: string[];
  excerpt: string;
};

export type PageNavLink = { ref: string; text: string; href: string | null };

/* eslint-disable */
export async function crmPageAgent(cmd: PageCommand): Promise<unknown> {
  const w = window as unknown as { __amorCrm?: { refs: Map<string, Element>; seq: number } };
  const st = w.__amorCrm || (w.__amorCrm = { refs: new Map(), seq: 0 });
  const t0 = performance.now();
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  const visible = (el: Element | null): boolean => {
    if (!el || !(el as HTMLElement).getBoundingClientRect) return false;
    const r = (el as HTMLElement).getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el as HTMLElement);
    return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity || "1") > 0.05;
  };
  const text = (el: Element | null): string =>
    ((el && ((el as HTMLElement).innerText || el.textContent)) || "").replace(/\s+/g, " ").trim();
  const digits = (s: string) => s.replace(/\D/g, "");
  const phonesIn = (s: string): string[] => {
    const out: string[] = [];
    const re = /(?:\+?\d[\d\s().-]{5,}\d)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      const raw = m[0].trim();
      const d = digits(raw);
      // Phone shapes only: 7 digits written 555-0117, 10 (US), 11 with a leading 1,
      // or a +country number. Dates, money, VIN tails and policy numbers fall out.
      const ok =
        (d.length === 7 && /^\d{3}[-.\s]\d{4}$/.test(raw)) ||
        d.length === 10 ||
        (d.length === 11 && d.startsWith("1")) ||
        (raw.startsWith("+") && d.length >= 8 && d.length <= 15);
      if (ok && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(raw)) out.push(raw);
    }
    return out;
  };
  const cssPath = (el: Element): string => {
    const he = el as HTMLElement;
    if (he.id && /^[A-Za-z][\w-]*$/.test(he.id)) return `#${he.id}`;
    const attrs = ["aria-label", "placeholder", "name", "data-testid", "type"];
    for (const a of attrs) {
      const v = el.getAttribute(a);
      if (v && v.length < 80) {
        const sel = `${el.tagName.toLowerCase()}[${a}="${v.replace(/"/g, '\\"')}"]`;
        try {
          if (document.querySelectorAll(sel).length === 1) return sel;
        } catch {}
      }
    }
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && cur !== document.body && parts.length < 6) {
      const parent: Element | null = cur.parentElement;
      if (!parent) break;
      const same = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName);
      parts.unshift(
        same.length > 1 ? `${cur.tagName.toLowerCase()}:nth-of-type(${same.indexOf(cur) + 1})` : cur.tagName.toLowerCase(),
      );
      cur = parent;
    }
    return parts.join(" > ");
  };
  const remember = (el: Element): string => {
    const ref = `r${++st.seq}`;
    st.refs.set(ref, el);
    return ref;
  };

  // ——— search boxes ———
  const findInputs = (): Array<{ el: HTMLInputElement; info: PageSearchInput }> => {
    const out: Array<{ el: HTMLInputElement; info: PageSearchInput }> = [];
    const els = Array.from(
      document.querySelectorAll<HTMLInputElement>(
        'input:not([type]),input[type="search"],input[type="text"],input[type="tel"],[role="searchbox"],[role="combobox"]',
      ),
    );
    for (const el of els) {
      if (!visible(el) || el.disabled || el.readOnly) continue;
      const hint = [
        el.getAttribute("aria-label"),
        el.getAttribute("placeholder"),
        el.getAttribute("name"),
        el.id,
        el.getAttribute("title"),
        el.closest("form")?.getAttribute("role"),
        el.closest("label") ? text(el.closest("label")) : "",
        el.id ? text(document.querySelector(`label[for="${el.id}"]`)) : "",
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      let score = 0;
      if (el.type === "search" || el.getAttribute("role") === "searchbox") score += 5;
      if (/search|find|lookup|look up|filter|quick|buscar|pesquis|query|\bq\b/.test(hint)) score += 4;
      if (/contact|customer|client|insured|account|people|person|household|policy|name|phone/.test(hint)) score += 2;
      if (/global|everything|all\b|anything/.test(hint)) score += 1;
      if (el.closest('[role="search"],header,nav,[class*="search" i],[class*="topbar" i]')) score += 1;
      if (/email|password|zip|postal|date|amount|address|city/.test(hint) && !/search/.test(hint)) score -= 4;
      if (score <= 0) continue;
      out.push({ el, info: { selector: cssPath(el), label: hint.slice(0, 80), score } });
    }
    return out.sort((a, b) => b.info.score - a.info.score);
  };

  const signedOut = (): boolean => {
    const pw = Array.from(document.querySelectorAll('input[type="password"]')).some(visible);
    if (pw) return true;
    const path = location.pathname.toLowerCase();
    const loginUrl = /(^|\/)(login|log-in|signin|sign-in|sign_in|auth|sso|session\/new|account\/login)(\/|$)/.test(path);
    if (!loginUrl) return false;
    return findInputs().length === 0;
  };

  // ——— result rows ———
  const UNIT_SEL =
    'a[href],button,[role="option"],[role="row"],[role="link"],[role="button"],[role="listitem"],[role="gridcell"],tr,li,[data-href],[onclick]';

  const collect = (phoneDigits?: string | null, nameTokens?: string[]): PageCandidate[] => {
    const want = (phoneDigits || "").slice(-7);
    const toks = (nameTokens || []).filter((t) => t.length > 1);
    const units: Array<{ el: Element; t: string; phones: string[] }> = [];
    for (const el of Array.from(document.querySelectorAll(UNIT_SEL))) {
      if (!visible(el)) continue;
      if (el.querySelector("input,textarea,select") && !/^(tr|li)$/i.test(el.tagName)) continue;
      const t = text(el);
      if (t.length < 3 || t.length > 400) continue;
      const phones = phonesIn(t);
      const lower = t.toLowerCase();
      const phoneHit = phones.length > 0 && (!want || phones.some((p) => digits(p).endsWith(want)));
      const nameHit = toks.length > 0 && toks.some((tok) => lower.includes(tok));
      if (!phoneHit && !nameHit) continue;
      units.push({ el, t, phones });
    }
    // Keep the innermost unit that still carries the evidence (phone / text).
    const kept = units.filter(
      (u) =>
        !units.some(
          (d) =>
            d !== u &&
            u.el.contains(d.el) &&
            (u.phones.length > 0
              ? u.phones.every((p) => d.phones.some((q) => digits(q) === digits(p)))
              : d.t === u.t),
        ),
    );
    return kept.slice(0, 40).map((u) => {
      const titleEl =
        u.el.querySelector("a[href]") ||
        u.el.querySelector("strong,b,h3,h4,h5,[class*='name' i],[class*='title' i],[class*='font-medium' i]") ||
        (u.el.tagName === "TR" ? u.el.querySelector("td:not(:empty) + td, td") : null);
      let title = text(titleEl);
      if (!title || phonesIn(title).length > 0) {
        title = u.t.split(/ [·|•–-] | {2,}/)[0] || u.t;
        const firstPhone = phonesIn(title)[0];
        if (firstPhone) title = title.slice(0, title.indexOf(firstPhone)).trim();
      }
      const a = (u.el.matches("a[href]") ? u.el : u.el.querySelector("a[href]")) as HTMLAnchorElement | null;
      return {
        ref: remember(u.el),
        title: title.slice(0, 120),
        text: u.t.slice(0, 300),
        phones: u.phones,
        href: a ? a.href : u.el.getAttribute("data-href"),
      };
    });
  };

  const noResults = (): boolean =>
    /\b(no (matches|results|records|contacts|customers|clients)( found)?|nothing found|0 results|no data|not found)\b/i.test(
      text(document.body).slice(0, 20000),
    );

  /** Wait until the DOM stops changing, an early hit shows up, or time runs out. */
  const settle = async (opts: {
    maxMs: number;
    quietMs: number;
    until?: () => boolean;
    requireChange?: boolean;
  }): Promise<{ changed: boolean }> => {
    let changed = false;
    let last = performance.now();
    const mo = new MutationObserver(() => {
      changed = true;
      last = performance.now();
    });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const start = performance.now();
    try {
      while (performance.now() - start < opts.maxMs) {
        await sleep(40);
        if (opts.until && opts.until()) return { changed: true };
        const quietFor = performance.now() - last;
        if (changed && quietFor >= opts.quietMs) return { changed };
        if (!changed && opts.requireChange && performance.now() - start > 450) return { changed: false };
        if (!changed && !opts.requireChange && quietFor >= opts.quietMs) return { changed };
      }
      return { changed };
    } finally {
      mo.disconnect();
    }
  };

  const typeInto = (el: HTMLInputElement, value: string) => {
    el.focus();
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value") || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    const set = (v: string) => (desc && desc.set ? desc.set.call(el, v) : (el.value = v));
    set("");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    set(value);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
    const last = value.slice(-1);
    el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: last }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: last }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  /** Watch mode: a visible ring on what Amor is about to use (removed after a moment). */
  const highlight = (el: Element, ms = 900) => {
    const he = el as HTMLElement;
    if (!he.style) return;
    const prev = { outline: he.style.outline, offset: he.style.outlineOffset };
    he.style.outline = "3px solid Highlight";
    he.style.outlineOffset = "2px";
    setTimeout(() => {
      he.style.outline = prev.outline;
      he.style.outlineOffset = prev.offset;
    }, ms);
  };



  const pressEnter = (el: HTMLInputElement) => {
    const init = { bubbles: true, cancelable: true, key: "Enter", code: "Enter", keyCode: 13, which: 13 } as KeyboardEventInit;
    const down = el.dispatchEvent(new KeyboardEvent("keydown", init));
    el.dispatchEvent(new KeyboardEvent("keypress", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
    const form = el.form;
    if (down && form) {
      try {
        form.requestSubmit();
      } catch {
        form.submit();
      }
    }
  };


  // ——— forms (new contact) ———
  const FILLABLE =
    'input:not([type]),input[type="text"],input[type="email"],input[type="tel"],input[type="date"],input[type="number"],select,textarea';
  const labelFor = (el: Element): string => {
    const he = el as HTMLInputElement;
    const own = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();
    if (he.id) {
      const l = document.querySelector(`label[for="${CSS.escape(he.id)}"]`);
      if (l && own(text(l))) return own(text(l));
    }
    const wrap = el.closest("label");
    if (wrap) {
      const clone = wrap.cloneNode(true) as Element;
      clone.querySelectorAll("input,select,textarea,option").forEach((x) => x.remove());
      if (own(clone.textContent)) return own(clone.textContent);
    }
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const t = by.split(/\s+/).map((id) => text(document.getElementById(id))).join(" ");
      if (own(t)) return own(t);
    }
    if (own(el.getAttribute("aria-label"))) return own(el.getAttribute("aria-label"));
    // A short text right before the control in the same field wrapper.
    let prev: Element | null = el.previousElementSibling;
    while (prev && !text(prev)) prev = prev.previousElementSibling;
    if (prev && text(prev).length <= 40) return text(prev);
    const parentPrev = el.parentElement?.previousElementSibling;
    if (parentPrev && text(parentPrev).length <= 40 && !parentPrev.querySelector(FILLABLE)) return text(parentPrev);
    return own(el.getAttribute("placeholder")) || own(el.getAttribute("name")) || "";
  };
  const fieldsIn = (root: Element): Array<{ el: HTMLElement; info: PageFormField }> => {
    const out: Array<{ el: HTMLElement; info: PageFormField }> = [];
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(FILLABLE))) {
      const ctl = el as HTMLInputElement;
      if (!visible(el) || ctl.disabled || ctl.readOnly) continue;
      if (el.closest('[role="search"]') || ctl.type === "search") continue;
      const raw = labelFor(el);
      const label = raw.replace(/\s*[*:]+\s*$/, "").replace(/\s*\(required\)\s*$/i, "").trim();
      if (!label || label.length > 60) continue;
      const required =
        ctl.required || el.getAttribute("aria-required") === "true" || /\*\s*:?\s*$|\(required\)/i.test(raw);
      const tag = el.tagName.toLowerCase();
      const kind = (tag === "select" ? "select" : tag === "textarea" ? "textarea" : ["email", "tel", "date", "number"].includes(ctl.type) ? ctl.type : "text") as PageFormField["kind"];
      const options =
        tag === "select"
          ? Array.from((el as HTMLSelectElement).options)
              .filter((o) => o.value !== "" && !/^(select|choose|--|—)/i.test(o.text.trim()))
              .map((o) => o.text.trim())
          : [];
      out.push({ el, info: { selector: cssPath(el), label, required, kind, options, value: kind === "select" ? ((el as HTMLSelectElement).selectedOptions[0]?.value ? (el as HTMLSelectElement).selectedOptions[0].text : "") : ctl.value } });
    }
    return out;
  };
  const formRoot = (want?: string): Element | null => {
    const roots = Array.from(document.querySelectorAll('[role="dialog"],dialog[open],form')).filter(visible);
    let wantRe: RegExp | null = null;
    try {
      wantRe = want ? new RegExp(want, "i") : null;
    } catch {}
    // An open dialog wins over the page behind it.
    const dialogs = roots.filter((r) => r.matches('[role="dialog"],dialog[open]') && fieldsIn(r).length > 0);
    const pool = dialogs.length ? dialogs : roots;
    if (wantRe) {
      const hit = pool.find((r) => fieldsIn(r).some((f) => wantRe!.test(f.info.label)));
      if (hit) return hit;
    }
    let best: Element | null = null;
    let bestN = wantRe ? 0 : 1;
    for (const r of pool) {
      const n = fieldsIn(r).length;
      if (n > bestN) {
        best = r;
        bestN = n;
      }
    }
    return best;
  };
  const submitIn = (root: Element): Element | null => {
    const btns = Array.from(root.querySelectorAll('button,[role="button"],input[type="submit"]')).filter(visible);
    const label = (b: Element) => text(b) || (b as HTMLInputElement).value || b.getAttribute("aria-label") || "";
    return (
      btns.find((b) => /^(create|save|add|submit|post|log|update|done)\b/i.test(label(b)) && !/cancel|close|delete/i.test(label(b))) ||
      btns.find((b) => (b as HTMLButtonElement).type === "submit") ||
      null
    );
  };
  const formErrors = (root: Element): string[] => {
    const out = new Set<string>();
    // Messages often sit just outside the <form> (a banner above it, a toast).
    const scope = root.closest("main,[role='main'],[role='dialog'],dialog") || document.body;
    scope.querySelectorAll('[role="alert"],[aria-live="assertive"],.error,.errors,[class*="error" i],[class*="invalid" i]').forEach((e) => {
      const t = text(e);
      if (visible(e) && t && t.length < 160) out.add(t);
    });
    for (const { el, info } of fieldsIn(root)) {
      const c = el as HTMLInputElement;
      if (el.getAttribute("aria-invalid") === "true" || (c.validity && !c.validity.valid)) out.add(`${info.label}: ${c.validationMessage || "invalid"}`);
    }
    return Array.from(out).slice(0, 8);
  };

  const clickLikeAPerson = (el: Element) => {
    (el as HTMLElement).scrollIntoView?.({ block: "center" });
    const r = (el as HTMLElement).getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent("pointerover", base));
    el.dispatchEvent(new MouseEvent("mouseover", base));
    el.dispatchEvent(new PointerEvent("pointerdown", { ...base, pointerType: "mouse", isPrimary: true }));
    el.dispatchEvent(new MouseEvent("mousedown", base));
    (el as HTMLElement).focus?.();
    el.dispatchEvent(new PointerEvent("pointerup", { ...base, pointerType: "mouse", isPrimary: true }));
    el.dispatchEvent(new MouseEvent("mouseup", base));
    (el as HTMLElement).click();
  };

  try {
    switch (cmd.op) {
      case "probe": {
        const inputs = findInputs().map((x) => x.info);
        return {
          url: location.href,
          title: document.title,
          ready: document.readyState === "complete" && text(document.body).length > 40,
          signedOut: signedOut(),
          inputs,
        } satisfies PageProbe;
      }

      case "search": {
        let input: HTMLInputElement | null = null;
        if (cmd.inputSelector) {
          try {
            const el = document.querySelector<HTMLInputElement>(cmd.inputSelector);
            if (el && visible(el)) input = el;
          } catch {}
        }
        if (!input) input = findInputs()[0]?.el ?? null;
        if (!input) {
          return { url: location.href, inputSelector: null, pressedEnter: false, noResultsText: false, candidates: [], ms: 0, error: "no_search_box" } satisfies PageSearchResult;
        }
        const selector = cssPath(input);
        const want = (cmd.phoneDigits || "").slice(-7);
        const toks = cmd.nameTokens || [];
        const early = () => {
          if (!want && toks.length === 0) return false;
          return collect(cmd.phoneDigits, toks).some((c) =>
            want ? c.phones.some((p) => digits(p).endsWith(want)) : toks.every((t) => c.text.toLowerCase().includes(t)),
          );
        };
        if (cmd.visible) {
          // Watch mode costs no time: the box is ringed and the query lands in it at once.
          highlight(input, 1500);
          (input as HTMLElement).scrollIntoView?.({ block: "center" });
        }
        typeInto(input, cmd.query);
        const s = cmd.submitWithEnter
          ? { changed: false }
          : await settle({ maxMs: cmd.timeoutMs ?? 2500, quietMs: 250, until: early, requireChange: true });
        let pressedEnter = false;
        if (!s.changed) {
          // Search-as-you-type did nothing: this CRM searches on Enter / submit.
          // Return right away: the page may navigate, and the caller collects after.
          pressedEnter = true;
          setTimeout(() => pressEnter(input!), 0);
          return {
            url: location.href,
            inputSelector: selector,
            pressedEnter,
            noResultsText: false,
            candidates: [],
            ms: Math.round(performance.now() - t0),
          } satisfies PageSearchResult;
        }
        return {
          url: location.href,
          inputSelector: selector,
          pressedEnter,
          noResultsText: noResults(),
          candidates: collect(cmd.phoneDigits, toks),
          ms: Math.round(performance.now() - t0),
        } satisfies PageSearchResult;
      }

      case "collect": {
        await settle({ maxMs: 2000, quietMs: 250 });
        return {
          url: location.href,
          inputSelector: null,
          pressedEnter: false,
          noResultsText: noResults(),
          candidates: collect(cmd.phoneDigits, cmd.nameTokens),
          ms: Math.round(performance.now() - t0),
        } satisfies PageSearchResult;
      }

      case "open": {
        const el = st.refs.get(cmd.ref);
        if (!el || !el.isConnected) return { ok: false, error: "stale_ref" };
        const target =
          (el.matches("a[href],button,[role='link'],[role='button'],[role='option']") ? el : null) ||
          el.querySelector("a[href]") ||
          el.querySelector("[role='link'],button:not([aria-label*='select' i]):not([role='checkbox'])") ||
          el;
        const before = location.href;
        if (cmd.visible) {
          // Ring the result Amor picks; the click doesn't wait for it.
          (target as HTMLElement).scrollIntoView?.({ block: "center" });
          highlight(el, 1200);
        }
        // Click after returning, so a full page navigation can't swallow the reply.
        setTimeout(() => clickLikeAPerson(target), 0);
        return { ok: true, before };
      }

      case "record": {
        await settle({ maxMs: 2500, quietMs: 250 });
        const fields: Array<{ label: string; value: string }> = [];
        const seen = new Set<string>();
        const push = (label: string, value: string) => {
          label = label.replace(/[:*]\s*$/, "").trim();
          value = value.trim();
          if (!label || !value || label.length > 40 || value.length > 200 || value === "—" || value === "-") return;
          const key = label.toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          fields.push({ label, value });
        };
        for (const dt of Array.from(document.querySelectorAll("dt"))) {
          const dd = dt.nextElementSibling;
          if (dd && dd.tagName === "DD" && visible(dt)) push(text(dt), text(dd));
        }
        for (const tr of Array.from(document.querySelectorAll("tr"))) {
          const cells = tr.querySelectorAll("th,td");
          if (cells.length === 2 && visible(tr)) push(text(cells[0]), text(cells[1]));
        }
        for (const label of Array.from(document.querySelectorAll("label"))) {
          const forId = label.getAttribute("for");
          const ctl = (forId && document.getElementById(forId)) || label.querySelector("input,select,textarea");
          if (ctl && visible(ctl)) push(text(label), (ctl as HTMLInputElement).value || text(ctl));
        }
        // Generic "Label / value" pairs: a short label element followed by its value.
        // Only labels that read like CRM field names, outside menus and buttons.
        const KNOWN =
          /^(full name|name|first name|last name|phone|mobile|cell|home phone|work phone|alternate phone|e-?mail|address|mailing address|street|city|state|zip|zip code|postal code|date of birth|dob|birth ?date|status|type|producer|agent|csr|account manager|source|carrier|prior carrier|current carrier|policy|policy #|policy number|premium|total premium|effective|effective date|expiration|expiration date|renewal|renewal date|x-?date|lines?|line of business|lob|customer since|client since|tags?|notes?|most recent note|preferred language|language|spouse|household)$/i;
        const labelish = Array.from(document.querySelectorAll("main *, [role='main'] *, body *")).filter((el) => {
          if (el.children.length > 0 || !visible(el)) return false;
          if (el.closest("nav,header,aside,button,a,[role='navigation'],[role='menu'],[role='tablist'],[role='button']")) return false;
          const t = text(el);
          if (t.length < 2 || t.length > 30 || /[\d@]/.test(t) || /[.!?]$/.test(t)) return false;
          const cls = String((el as HTMLElement).className || "");
          return KNOWN.test(t.replace(/[:*]\s*$/, "")) || /label|caption|field-?name|\bkey\b|term/i.test(cls);
        });
        for (const el of labelish.slice(0, 600)) {
          const next = el.nextElementSibling || el.parentElement?.nextElementSibling;
          if (!next || !visible(next)) continue;
          const v = text(next);
          if (v && v !== text(el) && v.length <= 200) push(text(el), v);
          if (fields.length > 60) break;
        }
        const main = document.querySelector("main,[role='main']") || document.body;
        const heading =
          Array.from(main.querySelectorAll("h1,h2,[role='heading']")).find((h) => visible(h) && text(h).length > 2 && text(h).length < 80) ||
          null;
        const body = text(main);
        return {
          url: location.href,
          title: document.title,
          name: text(heading),
          fields: fields.slice(0, 60),
          phones: phonesIn(body).slice(0, 10),
          excerpt: body.slice(0, 4000),
        } satisfies PageRecord;
      }

      case "nav": {
        const re = /\b(contacts?|customers?|clients?|insureds?|accounts?|people|households?|search)\b/i;
        const links = Array.from(document.querySelectorAll("a[href],[role='link'],[role='tab'],button,[role='menuitem']"))
          .filter((el) => visible(el) && re.test(text(el)) && text(el).length <= 30)
          .slice(0, 8)
          .map((el) => ({ ref: remember(el), text: text(el), href: (el as HTMLAnchorElement).href || null }));
        return links satisfies PageNavLink[];
      }

      case "newContact": {
        const re = /^\+?\s*(new|add|create)\b.{0,20}\b(contact|client|customer|insured|person|people|lead|account|household)s?\b|^\+\s*(new|add)$/i;
        const els = Array.from(document.querySelectorAll("a[href],button,[role='button'],[role='link'],[role='menuitem']"))
          .filter((el) => visible(el))
          .map((el) => ({ el, t: text(el) || el.getAttribute("aria-label") || el.getAttribute("title") || "" }))
          .filter((x) => x.t.length <= 40 && re.test(x.t.trim()))
          .sort((a, b) => a.t.length - b.t.length);
        const hit = els[0];
        if (!hit) return { ok: false };
        setTimeout(() => clickLikeAPerson(hit.el), 0);
        return { ok: true, text: hit.t };
      }

      case "openAction": {
        const res: Record<string, RegExp> = {
          edit: /^(edit|update|modify)\b(?!.{0,20}\b(note|task|activity)s?\b).{0,24}$|^✎$|^✏/i,
          note: /^\+?\s*(?:(add|new|log|write|create)\b.{0,12}\b(note|comment|activity|call)s?|notes?)\s*$/i,
          task: /^\+?\s*(?:(add|new|create|schedule)\b.{0,12}\b(task|follow[- ]?up|reminder|to-?do)s?|tasks?)\s*$/i,
        };
        const re = res[cmd.action];
        const els = Array.from(document.querySelectorAll("a[href],button,[role='button'],[role='link'],[role='menuitem'],[role='tab']"))
          .filter((el) => visible(el) && !el.closest("nav,[role='navigation']"))
          .map((el) => ({ el, t: (text(el) || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim() }))
          .filter((x) => x.t.length <= 40 && re.test(x.t))
          .sort((a, b) => a.t.length - b.t.length);
        const hit = els[0];
        if (!hit) return { ok: false };
        setTimeout(() => clickLikeAPerson(hit.el), 0);
        return { ok: true, text: hit.t };
      }

      case "readForm": {
        await settle({ maxMs: 1500, quietMs: 200 });
        const root = formRoot(cmd.want);
        if (!root) return { url: location.href, found: false, fields: [], submitText: null, errors: [] } satisfies PageForm;
        const submit = submitIn(root);
        return {
          url: location.href,
          found: true,
          fields: fieldsIn(root).map((x) => x.info),
          submitText: submit ? text(submit) || (submit as HTMLInputElement).value || null : null,
          errors: formErrors(root),
        } satisfies PageForm;
      }

      case "fillForm": {
        const results: Array<{ selector: string; ok: boolean; value: string }> = [];
        for (const v of cmd.values) {
          let el: HTMLElement | null = null;
          try {
            el = document.querySelector<HTMLElement>(v.selector);
          } catch {}
          if (!el) {
            results.push({ selector: v.selector, ok: false, value: "" });
            continue;
          }
          if (el.tagName === "SELECT") {
            const sel = el as HTMLSelectElement;
            const want = v.value.trim().toLowerCase();
            const opt = Array.from(sel.options).find((o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want);
            if (!opt) {
              results.push({ selector: v.selector, ok: false, value: "" });
              continue;
            }
            const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
            desc && desc.set ? desc.set.call(sel, opt.value) : (sel.value = opt.value);
            sel.dispatchEvent(new Event("input", { bubbles: true }));
            sel.dispatchEvent(new Event("change", { bubbles: true }));
            results.push({ selector: v.selector, ok: sel.value === opt.value, value: opt.text });
          } else {
            typeInto(el as HTMLInputElement, v.value);
            (el as HTMLElement).blur?.();
            el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
            results.push({ selector: v.selector, ok: (el as HTMLInputElement).value === v.value, value: (el as HTMLInputElement).value });
          }
        }
        return results;
      }

      case "submitForm": {
        const root = formRoot(cmd.want);
        const btn = root ? submitIn(root) : null;
        if (!btn) return { ok: false };
        setTimeout(() => clickLikeAPerson(btn), 0);
        return { ok: true, text: text(btn) };
      }

      case "clickNav": {
        const el = st.refs.get(cmd.ref);
        if (!el || !el.isConnected) return { ok: false };
        setTimeout(() => clickLikeAPerson(el), 0);
        return { ok: true, url: location.href };
      }
    }
  } catch (err) {
    return { error: String((err as Error)?.message || err) };
  }
  return null;
}

/** JavaScript source that runs one command inside the CRM page. */
export function crmPageScript(cmd: PageCommand): string {
  // Some bundlers (tsx, esbuild keepNames) wrap inner functions in __name(); give
  // the injected copy a no-op so the source runs the same in any page.
  return `(() => { const __name = (f) => f; return (${crmPageAgent.toString()})(${JSON.stringify(cmd)}); })()`;
}
