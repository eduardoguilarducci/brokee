/**
 * Finds the tasks a person repeats in a few days of recorded work.
 *
 * No model: the same recording always gives the same answer, and it costs
 * nothing to run. The steps are:
 *   1. Give every action a comparable name (app + page + control), blanking the
 *      parts that are record data, such as the customer row that was clicked.
 *   2. Collect every action sequence that occurs at least `minRuns` times.
 *   3. For each, look for all runs, tolerating a skipped step or an interruption.
 *   4. Keep the sequence that explains the most repeated work, take its actions
 *      out, and look again.
 */
import type { LearnedStep, LearnedWorkflow, ValueShape, WatchEvent, WorkflowParam } from "./types";
import { isConsequentialLabel } from "./values";

export type MineOptions = {
  minRuns?: number;
  minSteps?: number;
  maxSteps?: number;
  /** A pause this long ends a run. */
  idleMs?: number;
  /** Unrelated actions tolerated between two steps of a run. */
  maxExtra?: number;
  maxWorkflows?: number;
};

/** A step may be missing from a run, but this share of them must be there. */
const MIN_COVERAGE = 0.75;
/** Time between two actions counts as work up to this long. */
const ACTIVE_GAP_MS = 60_000;
const LIST_ROLE = /row|cell|link|text|group|image|option|heading|unknown/i;
const SHORTLIST = 60;

type Run = { idx: Array<number | null>; hits: number };
type Candidate = { pattern: number[]; support: number };

function slotKey(e: WatchEvent): string {
  return [e.kind, e.app, e.place ?? "", e.role ?? ""].join("\u0001");
}

/**
 * A page address segment that takes many rarely repeated values is a record
 * (/contacts/maria-gonzalez), not a page.
 */
export function generalizePlaces(events: readonly WatchEvent[]): WatchEvent[] {
  const children = new Map<string, Map<string, number>>();
  for (const e of events) {
    const segs = e.place?.split("/") ?? [];
    for (let i = 1; i < segs.length; i++) {
      const parent = segs.slice(0, i).join("/");
      let m = children.get(parent);
      if (!m) children.set(parent, (m = new Map()));
      m.set(segs[i]!, (m.get(segs[i]!) ?? 0) + 1);
    }
  }
  const variable = new Set<string>();
  for (const [parent, m] of children) {
    if (m.size < 8) continue;
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    if (Math.max(...m.values()) / total < 0.25) variable.add(parent);
  }
  if (!variable.size) return [...events];
  return events.map((e) => {
    if (!e.place) return e;
    const segs = e.place.split("/");
    const out = segs.map((s, i) => (i > 0 && variable.has(segs.slice(0, i).join("/")) ? ":id" : s));
    return { ...e, place: out.join("/") };
  });
}

/** A double-click is recorded as a click and then a double-click. Keeps the second. */
function mergeDoubleClicks(events: readonly WatchEvent[]): WatchEvent[] {
  const out: WatchEvent[] = [];
  for (const e of events) {
    const prev = out[out.length - 1];
    if (e.kind === "double" && prev?.kind === "click" && e.at - prev.at < 1000 && e.app === prev.app && e.place === prev.place && e.label === prev.label) {
      out[out.length - 1] = { ...e, frame: e.frame ?? prev.frame };
    } else {
      out.push(e);
    }
  }
  return out;
}

/** One comparable name per event. List items that are data lose their label. */
function tokenize(events: readonly WatchEvent[], minRuns: number): string[] {
  const slots = new Map<string, Map<string, number>>();
  for (const e of events) {
    const key = slotKey(e);
    let m = slots.get(key);
    if (!m) slots.set(key, (m = new Map()));
    const label = e.label ?? "";
    m.set(label, (m.get(label) ?? 0) + 1);
  }
  return events.map((e) => {
    const key = slotKey(e);
    if (e.kind === "key") return `${key}\u0001${e.key ?? ""}`;
    const label = e.label ?? "";
    if (e.kind === "type" || e.kind === "paste") {
      // Pasting into a field and typing into it are the same step.
      return ["type", e.app, e.place ?? "", label].join("\u0001");
    }
    if (label && LIST_ROLE.test(e.role ?? "unknown")) {
      const m = slots.get(key)!;
      const total = [...m.values()].reduce((a, b) => a + b, 0);
      const n = m.get(label)!;
      if (m.size >= 3 && n < Math.max(minRuns, total * 0.15)) return `${key}\u0001*`;
    }
    return `${key}\u0001${label}`;
  });
}

/** Every sequence seen at least minRuns times that can't be extended without losing runs. */
function repeatedSequences(seq: Int32Array, o: Required<MineOptions>): Candidate[] {
  type Group = { len: number; at: number[] };
  const nonOverlapping = (g: Group) => {
    let n = 0;
    let end = -1;
    for (const p of g.at) {
      if (p >= end) {
        n += 1;
        end = p + g.len;
      }
    }
    return n;
  };
  let groups: Group[] = [];
  {
    const first = new Map<number, number[]>();
    for (let i = 0; i < seq.length; i++) {
      if (seq[i]! < 0) continue;
      const list = first.get(seq[i]!);
      if (list) list.push(i);
      else first.set(seq[i]!, [i]);
    }
    groups = [...first.values()].filter((at) => at.length >= o.minRuns).map((at) => ({ len: 1, at }));
  }
  const out: Candidate[] = [];
  while (groups.length) {
    const next: Group[] = [];
    for (const g of groups) {
      const support = nonOverlapping(g);
      const ext = new Map<number, number[]>();
      for (const p of g.at) {
        const t = seq[p + g.len];
        if (t === undefined || t < 0) continue;
        const list = ext.get(t);
        if (list) list.push(p);
        else ext.set(t, [p]);
      }
      let closed = true;
      for (const at of ext.values()) {
        if (at.length < o.minRuns) continue;
        const child = { len: g.len + 1, at };
        const s = nonOverlapping(child);
        if (s < o.minRuns) continue;
        if (s === support) closed = false;
        if (child.len <= o.maxSteps) next.push(child);
      }
      if (closed && g.len >= o.minSteps) {
        const pattern = Array.from(seq.subarray(g.at[0]!, g.at[0]! + g.len));
        if (!wrapsAround(pattern)) out.push({ pattern, support });
      }
    }
    groups = next;
  }
  return out;
}

/** True when the sequence is a task followed by the start of the same task again. */
function wrapsAround(p: number[]): boolean {
  for (let period = 1; period <= p.length - 2; period++) {
    let same = true;
    for (let i = period; i < p.length && same; i++) same = p[i] === p[i - period];
    if (same) return true;
  }
  return false;
}

/** All runs of a sequence, allowing interruptions and a few missing steps. */
function findRuns(seq: Int32Array, pattern: number[], maxExtra: number): Run[] {
  const runs: Run[] = [];
  let i = 0;
  while (i < seq.length) {
    if (seq[i] !== pattern[0]) {
      i += 1;
      continue;
    }
    const idx: Array<number | null> = new Array(pattern.length).fill(null);
    idx[0] = i;
    let hits = 1;
    let j = 1;
    let extra = 0;
    let last = i;
    for (let k = i + 1; k < seq.length && j < pattern.length && seq[k]! !== -1; k++) {
      const t = seq[k]!;
      if (t === -2) continue; // part of a task that was already found: a known interruption
      let to = -1;
      for (let skip = 0; skip <= 2 && j + skip < pattern.length; skip++) {
        if (pattern[j + skip] === t) {
          to = j + skip;
          break;
        }
      }
      if (to < 0) {
        // Starting over before getting anywhere: the new start is the real one.
        if (t === pattern[0] && hits === 1) {
          idx[0] = k;
          last = k;
          extra = 0;
          continue;
        }
        extra += 1;
        if (extra > maxExtra) break;
        continue;
      }
      idx[to] = k;
      hits += 1;
      j = to + 1;
      last = k;
      extra = 0;
    }
    if (hits / pattern.length >= MIN_COVERAGE) {
      runs.push({ idx, hits });
      i = last + 1;
    } else {
      i += 1;
    }
  }
  return runs;
}

/**
 * The best sequence is only what most runs share word for word. Add the steps
 * that happen in many runs but not all (an optional field), and cut what merely
 * followed the task a few times (checking mail after it).
 */
function refine(
  seq: Int32Array,
  pattern: number[],
  runs: Run[],
  o: Required<MineOptions>,
  nameOf: readonly string[],
): { pattern: number[]; runs: Run[] } {
  const share = (s: number) => runs.filter((r) => r.idx[s] != null).length / runs.length;
  let from = 0;
  let to = pattern.length;
  const parts = pattern.map((id) => (nameOf[id] ?? "").split("\u0001"));
  const site = (p: string[]) => `${p[1]} ${p[2]?.split("/")[0]}`;
  const unnamed = (p: string[]) => /^\*?$/.test(p[p.length - 1]!);
  const named = new Set(parts.filter((p) => !unnamed(p)).map(site));
  // Opening some message in an app the task doesn't otherwise use is not part of it.
  const stray = (s: number) => share(s) < 0.6 || (unnamed(parts[s]!) && (share(s) < 0.9 || !named.has(site(parts[s]!))));
  while (to - from > o.minSteps && stray(to - 1)) to -= 1;
  while (to - from > o.minSteps && stray(from)) from += 1;

  const full: number[] = [];
  for (let s = from; s < to; s++) {
    full.push(pattern[s]!);
    if (s + 1 >= to) break;
    const between = new Map<number, { runs: number; at: number }>();
    for (const r of runs) {
      const a = r.idx[s];
      const b = r.idx[s + 1];
      if (a == null || b == null) continue;
      const seen = new Set<number>();
      for (let k = a + 1; k < b; k++) {
        const t = seq[k]!;
        if (t < 0 || seen.has(t)) continue;
        seen.add(t);
        const e = between.get(t) ?? { runs: 0, at: 0 };
        between.set(t, { runs: e.runs + 1, at: e.at + k - a });
      }
    }
    const extra = [...between.entries()].filter(([, e]) => e.runs >= Math.max(2, runs.length * 0.4));
    extra.sort(([, x], [, y]) => x.at / x.runs - y.at / y.runs);
    // findRuns looks at most two steps ahead, so more would hide the next step.
    full.push(...extra.slice(0, 2).map(([t]) => t));
  }
  const again = findRuns(seq, full, o.maxExtra);
  return again.length >= runs.length ? { pattern: full, runs: again } : { pattern, runs };
}

function majority<T>(values: T[]): T | undefined {
  const n = new Map<T, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
}

function appName(step: { app: string; place?: string }): string {
  return step.place ? step.place.split("/")[0]! : step.app;
}

function describeWorkflow(steps: LearnedStep[]): { title: string; description: string } {
  const labels = steps.filter((s) => s.kind !== "type" && s.kind !== "paste" && s.label).map((s) => s.label!);
  const ends = labels.length > 1 ? [labels[0]!, labels[labels.length - 1]!] : labels;
  const where = [...new Set(steps.map(appName))];
  const fields = steps.filter((s) => s.kind === "type" || s.kind === "paste").length;
  return {
    title: `${where[0]}: ${ends.length ? [...new Set(ends)].join(" → ") : `${steps.length} steps`}`.slice(0, 120),
    description: `${steps.length} steps in ${where.join(", ")}${fields ? `, filling ${fields} field${fields === 1 ? "" : "s"}` : ""}.`,
  };
}

function toWorkflow(events: readonly WatchEvent[], runs: Run[], length: number): LearnedWorkflow {
  const steps: LearnedStep[] = [];
  const params: WorkflowParam[] = [];
  const paramRuns = new Map<string, Array<string | null>>();
  const taken = new Set<string>();

  const addParam = (base: string, name: string, shape: ValueShape, alwaysSame: boolean, secret: boolean) => {
    let id = base || "value";
    for (let n = 2; taken.has(id); n++) id = `${base || "value"}_${n}`;
    taken.add(id);
    params.push({ id, name, shape, alwaysSame, secret });
    return id;
  };

  for (let s = 0; s < length; s++) {
    const perRun = runs.map((r) => (r.idx[s] == null ? null : events[r.idx[s]!]!));
    const seen = perRun.filter((e): e is WatchEvent => !!e);
    const head = seen[0]!;
    const labels = new Set(seen.map((e) => e.label ?? ""));
    const label = labels.size === 1 ? head.label : undefined;
    const typed = head.kind === "type" || head.kind === "paste";
    const step: LearnedStep = {
      kind: typed ? "type" : head.kind,
      app: head.app,
      place: head.place,
      role: head.role,
      label,
      key: head.key,
      seenIn: seen.length / runs.length,
      consequential: !typed && head.kind !== "key" && isConsequentialLabel(label),
    };
    if (typed) {
      const secret = seen.some((e) => e.secret);
      const fps = perRun.map((e) => e?.value?.fp ?? null);
      // The same value typed twice in every run (a phone in two systems) is one input.
      const twin = secret
        ? undefined
        : [...paramRuns.entries()].find(([, other]) => {
            const both = fps.filter((fp, i) => fp && other[i]);
            return both.length >= 2 && fps.every((fp, i) => !fp || !other[i] || fp === other[i]) && new Set(both).size > 1;
          })?.[0];
      if (twin) {
        step.paramId = twin;
      } else {
        const known = fps.filter((fp): fp is string => !!fp);
        const shape = majority(seen.map((e) => e.value?.shape ?? "text")) ?? "text";
        // "Search" says where the value goes, not what it is.
        const name = !label || /^(search|find|filter|lookup|type here|enter)\b/i.test(label) ? shape : label;
        const id = addParam(slug(name), name, shape, known.length >= 3 && new Set(known).size === 1, secret);
        step.paramId = id;
        paramRuns.set(id, fps);
      }
    } else if (labels.size > 1) {
      step.paramId = addParam("item_to_pick", "item to pick from the list", "text", false, false);
    }
    steps.push(step);
  }

  const durations = runs.map((r) => {
    const at = r.idx.filter((i): i is number => i != null);
    let ms = 0;
    for (let k = at[0]! + 1; k <= at[at.length - 1]!; k++) ms += Math.min(ACTIVE_GAP_MS, events[k]!.at - events[k - 1]!.at);
    return ms;
  });
  const sorted = [...durations].sort((a, b) => a - b);
  const coverage = runs.reduce((a, r) => a + r.hits / length, 0) / runs.length;
  const named = steps.filter((s) => s.kind === "key" || s.label || s.paramId).length / length;
  const days = new Set(runs.map((r) => new Date(events[r.idx[0]!]!.at).toDateString())).size;
  const best = runs.reduce((a, r) => (r.hits > a.hits ? r : a));
  const confidence =
    named < 0.6 ? "low" : runs.length >= 5 && coverage >= 0.9 && named >= 0.9 ? "high" : "medium";

  return {
    id: "",
    ...describeWorkflow(steps),
    steps,
    params,
    runs: runs.length,
    days,
    minutesTotal: Math.round(durations.reduce((a, b) => a + b, 0) / 6000) / 10,
    medianSeconds: Math.round(sorted[Math.floor(sorted.length / 2)]! / 1000),
    confidence,
    frames: best.idx.flatMap((i) => (i != null && events[i]!.frame ? [events[i]!.frame!] : [])),
    exampleStartedAt: events[best.idx[0]!]!.at,
    looksLikeWork: null,
    namedBy: "rules",
  };
}

export function mineWorkflows(input: readonly WatchEvent[], opts: MineOptions = {}): LearnedWorkflow[] {
  const o: Required<MineOptions> = { minRuns: 3, minSteps: 4, maxSteps: 60, idleMs: 5 * 60_000, maxExtra: 6, maxWorkflows: 12, ...opts };
  const events = generalizePlaces(mergeDoubleClicks([...input].sort((a, b) => a.at - b.at)));
  if (events.length < o.minRuns * o.minSteps) return [];
  const names = tokenize(events, o.minRuns);

  // Repeats of one action (click, click, click) are one step. -1 separates sessions.
  const ids = new Map<string, number>();
  const seqList: number[] = [];
  const kept: WatchEvent[] = [];
  const pad: WatchEvent = { at: 0, kind: "key", app: "" };
  events.forEach((e, i) => {
    const prev = events[i - 1];
    if (prev && e.at - prev.at > o.idleMs) {
      seqList.push(-1);
      kept.push({ ...pad, at: prev.at });
    } else if (prev && names[i] === names[i - 1]) {
      return;
    }
    let id = ids.get(names[i]!);
    if (id === undefined) ids.set(names[i]!, (id = ids.size));
    seqList.push(id);
    kept.push(e);
  });
  const seq = Int32Array.from(seqList);

  const nameOf = [...ids.keys()];
  const found: LearnedWorkflow[] = [];
  while (found.length < o.maxWorkflows) {
    const shortlist = repeatedSequences(seq, o)
      .sort((a, b) => (b.pattern.length - 1) * b.support - (a.pattern.length - 1) * a.support)
      .slice(0, SHORTLIST);
    let best: { runs: Run[]; pattern: number[]; score: number } | null = null;
    for (const c of shortlist) {
      const runs = findRuns(seq, c.pattern, o.maxExtra);
      if (runs.length < o.minRuns) continue;
      const score = runs.reduce((a, r) => a + r.hits - 1, 0) + c.support * 0.01;
      if (!best || score > best.score) best = { runs, pattern: c.pattern, score };
    }
    if (!best) break;
    best = { ...best, ...refine(seq, best.pattern, best.runs, o, nameOf) };
    found.push(toWorkflow(kept, best.runs, best.pattern.length));
    // -2 breaks sequences like a session end does, but a run may continue past it.
    for (const r of best.runs) for (const i of r.idx) if (i != null) seq[i] = -2;
  }
  return found
    // Opening one message after another repeats too, but there is nothing in it to replay.
    .filter((w) => new Set(w.steps.filter((s) => s.label && s.kind !== "key").map((s) => s.label)).size >= 2)
    .sort((a, b) => b.minutesTotal - a.minutesTotal)
    .map((w, i) => ({ ...w, id: `wf-${i + 1}` }));
}
