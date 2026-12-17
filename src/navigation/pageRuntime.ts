/// <reference lib="dom" />
/**
 * Navigation engine, in-page half: observes and acts on ANY web app through its
 * page structure (roles, labels, form semantics). Injected as source text, so
 * `navPageRuntime` must stay self-contained (no imports, no outer variables).
 *
 * - observe: compact typed page model (interactive elements, labels, required,
 *   options, dialogs, errors) + stateVersion (meaningful-change hash) +
 *   fingerprint (what kind of page this is, independent of the record shown).
 * - run: executes a batch of already-bound actions in one round trip, checking
 *   before each action that the page has not meaningfully changed; stops at the
 *   first click/Enter that may navigate, so the caller can wait and re-observe.
 *
 * Never returns the value of sensitive fields (passwords, SSN, card numbers).
 */

export type PageLocator = {
  ref?: string;
  role?: string;
  label?: string;
  altLabels?: string[];
  /** Synonyms of the business concept (expanded by the caller). */
  synonyms?: string[];
  name?: string;
  placeholder?: string;
  text?: string;
  css?: string;
};

export type PageCondition =
  | { kind: "url_matches"; pattern: string }
  | { kind: "element_present"; locator: PageLocator }
  | { kind: "element_absent"; locator: PageLocator }
  | { kind: "text_present"; text: string }
  | { kind: "no_errors" }
  | { kind: "field_has_value"; locator: PageLocator; value: string };

export type PageAction =
  | { kind: "fill"; locator: PageLocator; value: string }
  | { kind: "select"; locator: PageLocator; value: string }
  | { kind: "check"; locator: PageLocator; checked: boolean }
  | { kind: "click"; locator: PageLocator }
  | { kind: "press"; locator: PageLocator; key: string }
  | { kind: "wait_for"; condition: PageCondition; timeoutMs?: number }
  | { kind: "verify"; condition: PageCondition }
  | { kind: "read"; into: string; locator?: PageLocator };

export type PageRuntimeCommand =
  | { op: "observe"; maxElements?: number }
  | { op: "run"; actions: PageAction[]; expectStateVersion?: string | null; deadlineMs?: number }
  | { op: "settle"; maxMs?: number; quietMs?: number };

export type PageActionResult = {
  index: number;
  kind: PageAction["kind"];
  ok: boolean;
  ms: number;
  error?: string;
  resolved?: { label: string; role: string; css?: string };
  read?: Record<string, string>;
  change?: string;
};

export type PageRunResult = {
  results: PageActionResult[];
  /** The batch stopped after an action that may navigate (click / Enter). */
  yielded: boolean;
  stateVersion: string;
  url: string;
};

/* eslint-disable */
export async function navPageRuntime(cmd: PageRuntimeCommand): Promise<unknown> {
  const w = window as unknown as { __amorNav?: { refs: Map<string, Element>; ids: WeakMap<Element, string>; seq: number } };
  const st = w.__amorNav || (w.__amorNav = { refs: new Map(), ids: new WeakMap(), seq: 0 });
  const t0 = performance.now();
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const norm = (s: string | null | undefined) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[*:]/g, " ")
      .replace(/[^a-z0-9#@ ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const text = (el: Element | null) =>
    ((el && ((el as HTMLElement).innerText || el.textContent)) || "").replace(/\s+/g, " ").trim();
  const visible = (el: Element | null): boolean => {
    if (!el || !(el as HTMLElement).getBoundingClientRect) return false;
    const he = el as HTMLElement;
    if (he.hidden) return false;
    const r = he.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) {
      // Native checkboxes/radios are often visually hidden behind a styled label.
      const t = (el as HTMLInputElement).type;
      if (!(el.tagName === "INPUT" && (t === "checkbox" || t === "radio"))) return false;
    }
    const cs = getComputedStyle(he);
    return cs.visibility !== "hidden" && cs.display !== "none";
  };
  const hash = (s: string) => {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  };
  const refOf = (el: Element) => {
    let id = st.ids.get(el);
    if (!id) {
      id = `e${++st.seq}`;
      st.ids.set(el, id);
    }
    st.refs.set(id, el);
    return id;
  };

  const INTERACTIVE =
    'input:not([type="hidden"]),select,textarea,button,a[href],[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="combobox"],[role="textbox"],[role="tab"],[role="menuitem"],[role="option"],[role="switch"],[contenteditable="true"]';

  const roleOf = (el: Element): string => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "input") {
      const t = ((el as HTMLInputElement).type || "text").toLowerCase();
      if (t === "checkbox") return "checkbox";
      if (t === "radio") return "radio";
      if (t === "submit" || t === "button" || t === "reset") return "button";
      if (t === "search") return "searchbox";
      return "textbox";
    }
    return tag;
  };

  const labelOf = (el: Element): string => {
    const aria = el.getAttribute("aria-label");
    if (aria) return aria.trim();
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const t = by
        .split(/\s+/)
        .map((id) => text(document.getElementById(id)))
        .join(" ")
        .trim();
      if (t) return t;
    }
    const id = (el as HTMLElement).id;
    if (id) {
      try {
        const l = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (l && text(l)) return text(l);
      } catch {}
    }
    const wrap = el.closest("label");
    if (wrap) {
      const t = text(wrap).replace(text(el), "").trim();
      if (t) return t;
    }
    const tag = el.tagName;
    if (tag === "BUTTON" || tag === "A" || /button|link|tab|menuitem|option/.test(el.getAttribute("role") || "")) {
      const t = text(el) || (el as HTMLInputElement).value || el.getAttribute("title") || "";
      if (t) return t.slice(0, 80);
    }
    if (tag === "INPUT" && /submit|button|reset/.test((el as HTMLInputElement).type)) return (el as HTMLInputElement).value || "";
    // Nearby text: previous sibling, or the cell/row label before it.
    let prev: Element | null = el.previousElementSibling;
    for (let i = 0; prev && i < 3; i++, prev = prev.previousElementSibling) {
      const t = text(prev);
      if (t && t.length <= 60 && !prev.matches(INTERACTIVE)) return t;
    }
    const parent = el.parentElement;
    if (parent) {
      let p: Element | null = parent.previousElementSibling;
      if (p && text(p).length <= 60 && !p.querySelector(INTERACTIVE)) return text(p);
      const own = Array.from(parent.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => (n.textContent || "").trim())
        .join(" ")
        .trim();
      if (own && own.length <= 60) return own;
    }
    return el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || "";
  };

  const SENSITIVE = /password|passcode|\bssn\b|social security|card number|cc-?num|cvv|cvc|routing|account number|\bpin\b|token|secret/i;
  const isSensitive = (el: Element, label: string) => {
    const t = ((el as HTMLInputElement).type || "").toLowerCase();
    const ac = el.getAttribute("autocomplete") || "";
    return t === "password" || /cc-|one-time-code/.test(ac) || SENSITIVE.test(label) || SENSITIVE.test(el.getAttribute("name") || "");
  };

  const cssHint = (el: Element): string | undefined => {
    const he = el as HTMLElement;
    if (he.id && /^[A-Za-z][\w-]*$/.test(he.id) && !/\d{3,}/.test(he.id)) return `#${he.id}`;
    for (const a of ["name", "aria-label", "data-testid", "placeholder"]) {
      const v = el.getAttribute(a);
      if (v && v.length < 60) {
        const sel = `${el.tagName.toLowerCase()}[${a}="${v.replace(/"/g, '\\"')}"]`;
        try {
          if (document.querySelectorAll(sel).length === 1) return sel;
        } catch {}
      }
    }
    return undefined;
  };

  type El = {
    el: Element;
    ref: string;
    role: string;
    tag: string;
    type?: string;
    label: string;
    name?: string;
    placeholder?: string;
    required?: boolean;
    enabled: boolean;
    checked?: boolean;
    value?: string;
    sensitive?: boolean;
    options?: string[];
    css?: string;
  };

  const elements = (): El[] => {
    const out: El[] = [];
    for (const el of Array.from(document.querySelectorAll(INTERACTIVE))) {
      if (!visible(el)) continue;
      if (el.closest("[aria-hidden='true']")) continue;
      const label = labelOf(el).slice(0, 120);
      const tag = el.tagName.toLowerCase();
      const input = el as HTMLInputElement;
      const sensitive = isSensitive(el, label);
      const role = roleOf(el);
      const e: El = {
        el,
        ref: refOf(el),
        role,
        tag,
        type: tag === "input" ? (input.type || "text").toLowerCase() : undefined,
        label,
        name: el.getAttribute("name") || undefined,
        placeholder: el.getAttribute("placeholder") || undefined,
        required: input.required || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(label) || undefined,
        enabled: !(input.disabled || el.getAttribute("aria-disabled") === "true"),
        css: cssHint(el),
        sensitive: sensitive || undefined,
      };
      if (role === "checkbox" || role === "radio" || role === "switch") {
        e.checked = input.checked ?? el.getAttribute("aria-checked") === "true";
      }
      if (tag === "select") {
        e.options = Array.from((el as HTMLSelectElement).options).map((o) => o.text.trim()).slice(0, 60);
        if (!sensitive) e.value = (el as HTMLSelectElement).selectedOptions[0]?.text.trim() ?? "";
      } else if ((tag === "input" || tag === "textarea") && !sensitive && !/checkbox|radio|submit|button/.test(e.type || "")) {
        e.value = input.value;
      }
      out.push(e);
    }
    return out;
  };

  const dialogs = () =>
    Array.from(document.querySelectorAll("[role='dialog'],[role='alertdialog'],dialog[open],[aria-modal='true']"))
      .filter(visible)
      .map((d) => text(d).slice(0, 200));

  const errors = () => {
    const out = new Set<string>();
    for (const el of Array.from(document.querySelectorAll("[role='alert'],[aria-live='assertive'],.error,.errors,.invalid-feedback,.field-error,[class*='error' i]"))) {
      if (!visible(el)) continue;
      const t = text(el);
      if (t && t.length <= 200) out.add(t);
    }
    for (const el of Array.from(document.querySelectorAll("[aria-invalid='true']"))) {
      if (visible(el)) out.add(`Invalid: ${labelOf(el)}`);
    }
    return [...out].slice(0, 10);
  };

  const routeShape = () =>
    location.pathname
      .split("/")
      .map((p) => (/\d/.test(p) || p.length > 24 ? ":id" : p))
      .join("/");

  const signature = (els: El[]) =>
    els
      .filter((e) => e.role !== "link")
      .map((e) => `${e.role}|${norm(e.label)}|${e.enabled ? 1 : 0}|${e.required ? 1 : 0}`)
      .join("\n");

  const stateVersion = (els: El[]) => hash(`${location.href}\n${signature(els)}\n${dialogs().join("|")}\n${errors().join("|")}`);
  const fingerprint = (els: El[]) =>
    hash(
      `${location.host}${routeShape()}\n` +
        [...new Set(els.filter((e) => /textbox|combobox|checkbox|radio|searchbox|switch/.test(e.role)).map((e) => norm(e.label)))].sort().join("|"),
    );

  // ——— locator resolution ———
  const resolve = (loc: PageLocator, els: El[]): { el?: El; error?: string } => {
    if (loc.ref) {
      const hit = els.find((e) => e.ref === loc.ref);
      if (hit) return { el: hit };
    }
    const want = [loc.label, ...(loc.altLabels || []), ...(loc.synonyms || [])].map(norm).filter(Boolean);
    const scored: Array<{ e: El; s: number }> = [];
    for (const e of els) {
      let s = 0;
      const l = norm(e.label);
      if (loc.css) {
        try {
          if (e.el.matches(loc.css)) s += 40;
        } catch {}
      }
      if (want.length && l) {
        if (want.includes(l)) s += 60;
        else if (want.some((x) => x.length >= 3 && (l.includes(x) || x.includes(l)) && Math.min(l.length, x.length) >= 3)) s += 30;
      }
      if (loc.name && e.name && norm(e.name) === norm(loc.name)) s += 30;
      if (loc.placeholder && e.placeholder && norm(e.placeholder) === norm(loc.placeholder)) s += 25;
      if (loc.text && norm(text(e.el)) === norm(loc.text)) s += 50;
      else if (loc.text && norm(text(e.el)).includes(norm(loc.text))) s += 20;
      if (loc.role) {
        const r = e.role === "searchbox" ? "textbox" : e.role;
        const lr = loc.role === "searchbox" ? "textbox" : loc.role;
        s += r === lr ? 10 : -35;
      }
      if (s > 0) scored.push({ e, s });
    }
    scored.sort((a, b) => b.s - a.s);
    if (!scored.length || scored[0].s < 35) return { error: "not_found" };
    if (scored[1] && scored[0].s - scored[1].s < 8) return { error: "ambiguous" };
    return { el: scored[0].e };
  };

  const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    el.focus();
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: value.slice(-1) }));
    el.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
  };

  const clickLikeAPerson = (el: Element) => {
    (el as HTMLElement).scrollIntoView?.({ block: "center" });
    const r = (el as HTMLElement).getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...base, pointerType: "mouse", isPrimary: true }));
    el.dispatchEvent(new MouseEvent("mousedown", base));
    (el as HTMLElement).focus?.();
    el.dispatchEvent(new PointerEvent("pointerup", { ...base, pointerType: "mouse", isPrimary: true }));
    el.dispatchEvent(new MouseEvent("mouseup", base));
    (el as HTMLElement).click();
  };

  const check = (c: PageCondition, els: El[]): boolean => {
    switch (c.kind) {
      case "url_matches":
        try {
          return new RegExp(c.pattern).test(location.href);
        } catch {
          return location.href.includes(c.pattern);
        }
      case "element_present":
        return Boolean(resolve(c.locator, els).el);
      case "element_absent":
        return resolve(c.locator, els).error === "not_found";
      case "text_present":
        return norm(text(document.body)).includes(norm(c.text));
      case "no_errors":
        return errors().length === 0;
      case "field_has_value": {
        const r = resolve(c.locator, els).el;
        if (!r) return false;
        const v = r.tag === "select" ? (r.el as HTMLSelectElement).selectedOptions[0]?.text ?? "" : (r.el as HTMLInputElement).value;
        return norm(v) === norm(c.value) || norm(v).replace(/\D/g, "") === norm(c.value).replace(/\D/g, "") && /\d/.test(c.value);
      }
    }
  };

  const settle = async (maxMs: number, quietMs: number) => {
    let last = performance.now();
    let changed = false;
    const mo = new MutationObserver(() => {
      changed = true;
      last = performance.now();
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const start = performance.now();
    try {
      while (performance.now() - start < maxMs) {
        await sleep(25);
        if (performance.now() - last >= quietMs) break;
      }
    } finally {
      mo.disconnect();
    }
    return changed;
  };

  try {
    if (cmd.op === "settle") {
      await settle(cmd.maxMs ?? 1500, cmd.quietMs ?? 120);
      return { ok: true };
    }

    if (cmd.op === "observe") {
      const els = elements();
      const max = cmd.maxElements ?? 150;
      const signedOut = els.some((e) => e.type === "password") && !els.some((e) => e.role === "searchbox");
      return {
        url: location.href,
        title: document.title,
        stateVersion: stateVersion(els),
        fingerprint: fingerprint(els),
        headings: Array.from(document.querySelectorAll("h1,h2,h3,[role='heading']"))
          .filter(visible)
          .map(text)
          .filter((t) => t && t.length < 100)
          .slice(0, 8),
        elements: els.slice(0, max).map(({ el, ...rest }) => rest),
        dialogs: dialogs(),
        errors: errors(),
        signedOut,
        ms: Math.round(performance.now() - t0),
      };
    }

    if (cmd.op === "run") {
      const results: PageActionResult[] = [];
      let els = elements();
      let version = stateVersion(els);
      if (cmd.expectStateVersion && cmd.expectStateVersion !== version) {
        // The caller planned against an older page: refuse rather than act blind.
        return { results: [{ index: 0, kind: cmd.actions[0]?.kind ?? "verify", ok: false, ms: 0, error: "stale" }], yielded: false, stateVersion: version, url: location.href } satisfies PageRunResult;
      }
      const deadline = performance.now() + (cmd.deadlineMs ?? 10_000);
      const dialogCount = dialogs().length;
      for (let i = 0; i < cmd.actions.length; i++) {
        const a = cmd.actions[i];
        const s0 = performance.now();
        if (performance.now() > deadline) {
          results.push({ index: i, kind: a.kind, ok: false, ms: 0, error: "timeout" });
          break;
        }
        // Meaningful change since the last action (a modal popped up): stop here.
        if (i > 0 && dialogs().length > dialogCount) {
          results.push({ index: i, kind: a.kind, ok: false, ms: 0, error: "state_changed", change: "dialog_opened" });
          break;
        }
        const push = (r: Omit<PageActionResult, "index" | "kind" | "ms">) =>
          results.push({ index: i, kind: a.kind, ms: Math.round(performance.now() - s0), ...r });

        if (a.kind === "wait_for") {
          const until = performance.now() + (a.timeoutMs ?? 3000);
          let ok = check(a.condition, els);
          while (!ok && performance.now() < until) {
            await sleep(40);
            els = elements();
            ok = check(a.condition, els);
          }
          push(ok ? { ok } : { ok, error: "timeout" });
          if (!ok) break;
          continue;
        }
        if (a.kind === "verify") {
          const ok = check(a.condition, els);
          push(ok ? { ok } : { ok, error: "condition_failed" });
          if (!ok) break;
          continue;
        }
        if (a.kind === "read") {
          if (a.locator) {
            const r = resolve(a.locator, els);
            if (!r.el) {
              push({ ok: false, error: r.error });
              break;
            }
            const v = r.el.sensitive ? "" : r.el.value ?? text(r.el.el);
            push({ ok: true, read: { [a.into]: v }, resolved: { label: r.el.label, role: r.el.role, css: r.el.css } });
          } else {
            const main = document.querySelector("main,[role='main']") || document.body;
            push({ ok: true, read: { [a.into]: text(main).slice(0, 4000) } });
          }
          continue;
        }

        const r = resolve(a.locator, els);
        if (!r.el) {
          push({ ok: false, error: r.error });
          break;
        }
        const target = r.el;
        const resolved = { label: target.label, role: target.role, css: target.css };
        if (!target.enabled) {
          push({ ok: false, error: "disabled", resolved });
          break;
        }
        if (a.kind === "fill") {
          if (target.sensitive) {
            // Secrets are typed by the human, never by Amor.
            push({ ok: false, error: "denied", resolved });
            break;
          }
          setValue(target.el as HTMLInputElement, a.value);
          push({ ok: true, resolved });
        } else if (a.kind === "select") {
          const sel = target.el as HTMLSelectElement;
          if (sel.tagName === "SELECT") {
            const want = norm(a.value);
            const opt =
              Array.from(sel.options).find((o) => norm(o.text) === want || norm(o.value) === want) ||
              Array.from(sel.options).find((o) => norm(o.text).startsWith(want) || want.startsWith(norm(o.text)) && norm(o.text).length > 1);
            if (!opt) {
              push({ ok: false, error: "not_found", resolved });
              break;
            }
            sel.value = opt.value;
            sel.dispatchEvent(new Event("input", { bubbles: true }));
            sel.dispatchEvent(new Event("change", { bubbles: true }));
            push({ ok: true, resolved });
          } else {
            // Custom combobox: type and pick the matching option.
            clickLikeAPerson(target.el);
            await settle(600, 80);
            const want = norm(a.value);
            const opt = Array.from(document.querySelectorAll("[role='option'],li,[data-value]")).find((o) => visible(o) && norm(text(o)) === want);
            if (!opt) {
              push({ ok: false, error: "not_found", resolved });
              break;
            }
            clickLikeAPerson(opt);
            push({ ok: true, resolved });
          }
        } else if (a.kind === "check") {
          const cur = (target.el as HTMLInputElement).checked ?? target.el.getAttribute("aria-checked") === "true";
          if (cur !== a.checked) clickLikeAPerson(target.el);
          push({ ok: true, resolved });
        } else if (a.kind === "click" || a.kind === "press") {
          const before = version;
          if (a.kind === "click") setTimeout(() => clickLikeAPerson(target.el), 0);
          else
            setTimeout(() => {
              const init = { bubbles: true, cancelable: true, key: a.key, code: a.key, keyCode: a.key === "Enter" ? 13 : a.key === "Tab" ? 9 : 27 } as KeyboardEventInit;
              const ok = target.el.dispatchEvent(new KeyboardEvent("keydown", init));
              target.el.dispatchEvent(new KeyboardEvent("keyup", init));
              const form = (target.el as HTMLInputElement).form;
              if (ok && a.key === "Enter" && form) {
                try {
                  form.requestSubmit();
                } catch {
                  form.submit();
                }
              }
            }, 0);
          push({ ok: true, resolved });
          // A click or Enter may navigate or re-render: hand back to the caller.
          return { results, yielded: true, stateVersion: before, url: location.href } satisfies PageRunResult;
        }
        // Dependent fields (state → carriers, product → coverages) react to selects
        // and checkboxes: let the app re-render, then re-read the page. Plain text
        // fills don't wait (that's what keeps a 15-field form fast).
        if (a.kind === "select" || a.kind === "check") {
          const changed = await settle(400, 50);
          els = elements();
          const next = stateVersion(els);
          if (next !== version) results[results.length - 1].change = "fields_changed";
          void changed;
          version = next;
        }
      }
      return { results, yielded: false, stateVersion: stateVersion(elements()), url: location.href } satisfies PageRunResult;
    }
  } catch (err) {
    return { error: String((err as Error)?.message || err) };
  }
  return null;
}

export function navPageScript(cmd: PageRuntimeCommand): string {
  return `(() => { const __name = (f) => f; return (${navPageRuntime.toString()})(${JSON.stringify(cmd)}); })()`;
}
