/**
 * Deterministic lesson segmenter. No model required.
 * Boundaries: app change, site-host change, or an explicit marker.
 */

import {
  assertLessonEventSeqs,
  isKnownRecEventType,
  type Lesson,
  type LessonAction,
  type LessonActionKind,
  type LessonParam,
  type LessonStep,
  type RecEvent,
  type StepBoundary,
  type Target,
  type TraceManifest,
  LESSON_FORMAT_VERSION,
} from "./schema";

const ACTIONABLE = new Set([
  "browser.navigate",
  "pointer.click",
  "pointer.double",
  "pointer.right",
  "pointer.drag",
  "pointer.scroll",
  "text.input",
  "key.press",
]);

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function hostFromUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
}

function pushUniq(arr: string[], v: string | undefined): void {
  if (v && !arr.includes(v)) arr.push(v);
}

function asTarget(payload: Record<string, unknown>): Target | undefined {
  const raw = payload.target;
  if (!raw || typeof raw !== "object") {
    const role = str(payload.role);
    const name = str(payload.name);
    const selector = str(payload.selector);
    const axIdentifier = str(payload.axIdentifier);
    const url = str(payload.url);
    if (!role && !name && !selector && !axIdentifier && !url) return undefined;
    return { role, name, selector, axIdentifier, url };
  }
  const t = raw as Record<string, unknown>;
  return {
    url: str(t.url),
    role: str(t.role),
    name: str(t.name),
    selector: str(t.selector),
    axIdentifier: str(t.axIdentifier),
    bounds:
      t.bounds && typeof t.bounds === "object"
        ? {
            x: num((t.bounds as Record<string, unknown>).x) ?? 0,
            y: num((t.bounds as Record<string, unknown>).y) ?? 0,
            width: num((t.bounds as Record<string, unknown>).width) ?? 0,
            height: num((t.bounds as Record<string, unknown>).height) ?? 0,
          }
        : undefined,
  };
}

function framePaths(payload: Record<string, unknown>): string[] {
  const out: string[] = [];
  const frame = payload.frame;
  if (frame && typeof frame === "object") {
    const file = str((frame as Record<string, unknown>).file);
    if (file) out.push(file.startsWith("frames/") ? file : `frames/${file}`);
  }
  const before = str(payload.beforeFrame);
  const after = str(payload.afterFrame);
  if (before) out.push(before.startsWith("frames/") ? before : `frames/${before}`);
  if (after) out.push(after.startsWith("frames/") ? after : `frames/${after}`);
  return out;
}

function actionKind(type: string, payload: Record<string, unknown>): LessonActionKind | null {
  switch (type) {
    case "pointer.click":
      return "click";
    case "pointer.double":
      return "double_click";
    case "pointer.right":
      return "right_click";
    case "pointer.drag":
      return "drag";
    case "pointer.scroll":
      return "scroll";
    case "text.input":
      return "type";
    case "key.press":
      return "key";
    case "browser.navigate":
      return "navigate";
    default:
      if (str(payload.selectValue)) return "select";
      return null;
  }
}

function actionValue(
  type: string,
  payload: Record<string, unknown>,
  params: LessonParam[],
): LessonAction["value"] | undefined {
  const redacted = payload.redacted;
  if (redacted && typeof redacted === "object" && (redacted as { redacted?: boolean }).redacted) {
    return { redacted: true };
  }
  if (type === "text.input") {
    const literal = str(payload.text) ?? str(payload.value);
    const paramId = str(payload.paramId);
    if (paramId) {
      return { literal, paramId };
    }
    if (literal !== undefined) {
      return { literal };
    }
  }
  if (type === "key.press") {
    const key = str(payload.key);
    if (key) return { literal: key };
  }
  void params;
  return undefined;
}

function pointFrom(payload: Record<string, unknown>): LessonAction["point"] | undefined {
  const x = num(payload.x);
  const y = num(payload.y);
  const viewportRaw = payload.viewport;
  if (x === undefined || y === undefined || !viewportRaw || typeof viewportRaw !== "object") {
    return undefined;
  }
  const vw = num((viewportRaw as Record<string, unknown>).width);
  const vh = num((viewportRaw as Record<string, unknown>).height);
  if (vw === undefined || vh === undefined) return undefined;
  return { x, y, viewport: { width: vw, height: vh } };
}

function summarizeStep(step: LessonStep): string {
  const bits: string[] = [];
  if (step.app) bits.push(step.app);
  if (step.urls.length) {
    const host = hostFromUrl(step.urls[0]);
    if (host) bits.push(`on ${host}`);
  }
  const typed = step.actions.filter((a) => a.action === "type" && a.value?.literal);
  if (typed.length) {
    bits.push(`typed ${typed.length === 1 ? "a value" : `${typed.length} values`}`);
  }
  const clicks = step.actions.filter((a) =>
    a.action === "click" || a.action === "double_click" || a.action === "right_click",
  );
  if (clicks.length && !typed.length) {
    const name = clicks[0]?.target?.name;
    bits.push(name ? `clicked “${name}”` : `clicked ${clicks.length === 1 ? "once" : `${clicks.length} times`}`);
  }
  if (step.boundary === "marker") bits.push("marker");
  return bits.join(" — ").trim() || "Activity";
}

function markerSuggestsParam(note: string): boolean {
  const n = note.toLowerCase();
  return (
    n.includes("changes") ||
    n.includes("parameter") ||
    n.includes("param") ||
    n.includes("variable") ||
    n.includes("every call") ||
    n.includes("each time")
  );
}

function slugParamId(seed: string, used: Set<string>): string {
  const base =
    seed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 40) || "param";
  let id = base;
  let i = 2;
  while (used.has(id)) {
    id = `${base}_${i}`;
    i += 1;
  }
  used.add(id);
  return id;
}

type MutableStep = LessonStep;

function openStep(
  steps: MutableStep[],
  startMs: number,
  boundary: StepBoundary,
  app?: string,
): MutableStep {
  const s: MutableStep = {
    index: steps.length,
    startMs,
    endMs: startMs,
    boundary,
    app,
    urls: [],
    summary: "",
    description: "",
    actions: [],
  };
  steps.push(s);
  return s;
}

export type BuildLessonOptions = {
  /** Extra params the user already pinned in review. */
  pinnedParams?: LessonParam[];
  title?: string;
};

/**
 * Cut a closed trace into a reviewable lesson. Pure and deterministic.
 * Narration attaches to the step whose time span contains it (post-pass).
 */
export function buildLesson(
  trace: TraceManifest,
  events: readonly RecEvent[],
  opts: BuildLessonOptions = {},
): Lesson {
  const ordered = events.slice().sort((a, b) => a.seq - b.seq || a.epochMs - b.epochMs);
  const steps: MutableStep[] = [];
  const params: LessonParam[] = [...(opts.pinnedParams ?? [])];
  const usedParamIds = new Set(params.map((p) => p.id));
  let cur: MutableStep | null = null;
  let curApp: string | undefined;
  let curHost: string | undefined;
  let frameCount = 0;
  let pendingParamNote: string | null = null;

  for (const ev of ordered) {
    if (!isKnownRecEventType(ev.type)) continue;
    const p = ev.payload;

    if (ev.type === "narration.segment") {
      continue; // attached after spans are closed
    }

    if (ev.type === "marker") {
      const note = str(p.note) ?? str(p.text) ?? "marker";
      cur = openStep(steps, ev.epochMs, "marker", curApp);
      cur.description = note;
      if (markerSuggestsParam(note)) {
        pendingParamNote = note;
      }
      continue;
    }

    if (ev.type === "app.focus") {
      const app = str(p.app) ?? str(p.name);
      let boundary: StepBoundary | null = null;
      if (!cur) boundary = "start";
      else if (app && app !== curApp) boundary = "app-change";
      if (boundary) cur = openStep(steps, ev.epochMs, boundary, app ?? curApp);
      if (app) curApp = app;
      if (cur && app && !cur.app) cur.app = app;
      pushUniq(cur!.urls, str(p.url));
      continue;
    }

    const url = str(p.url) ?? asTarget(p)?.url;
    const host = hostFromUrl(url);

    let boundary: StepBoundary | null = null;
    if (!cur) boundary = "start";
    else if (ev.type === "browser.navigate" && host && host !== curHost) boundary = "url-change";

    if (boundary) cur = openStep(steps, ev.epochMs, boundary, curApp);
    if (host) curHost = host;
    const step = cur!;
    pushUniq(step.urls, url);

    if (!ACTIONABLE.has(ev.type)) continue;

    const kind = actionKind(ev.type, p);
    if (!kind) continue;

    let value = actionValue(ev.type, p, params);
    if (
      pendingParamNote &&
      kind === "type" &&
      value?.literal &&
      !value.paramId &&
      !value.redacted
    ) {
      const id = slugParamId(pendingParamNote.replace(/changes.*/i, "").trim() || "value", usedParamIds);
      params.push({
        id,
        name: id.replace(/_/g, " "),
        description: pendingParamNote,
        example: value.literal,
        secret: false,
      });
      value = { ...value, paramId: id };
      pendingParamNote = null;
    } else if (kind === "type" && str(p.paramId) && value?.literal && !params.some((x) => x.id === str(p.paramId))) {
      const id = str(p.paramId)!;
      usedParamIds.add(id);
      params.push({
        id,
        name: str(p.paramName) ?? id.replace(/_/g, " "),
        description: str(p.paramDescription) ?? "",
        example: value.literal,
        secret: Boolean(value.redacted),
      });
    }

    const frames = framePaths(p);
    frameCount += frames.length;

    const action: LessonAction = {
      eventSeq: ev.seq,
      action: kind,
      target: asTarget(p),
      value,
      point: pointFrom(p),
      frames,
    };
    step.actions.push(action);
  }

  const lastEpoch = ordered.length ? ordered[ordered.length - 1]!.epochMs : trace.startedAt;
  const stopEpoch = trace.stoppedAt ?? lastEpoch;
  for (let i = 0; i < steps.length; i++) {
    steps[i]!.endMs = i + 1 < steps.length ? steps[i + 1]!.startMs : Math.max(steps[i]!.startMs, stopEpoch);
  }

  // Attach narration to the step whose span contains the segment.
  for (const ev of ordered) {
    if (ev.type !== "narration.segment") continue;
    const text = str(ev.payload.text);
    if (!text) continue;
    const step =
      steps.find((s) => ev.epochMs >= s.startMs && ev.epochMs < s.endMs) ??
      steps[steps.length - 1];
    if (!step) continue;
    step.narration = step.narration ? `${step.narration} ${text}` : text;
  }

  for (const s of steps) {
    s.summary = summarizeStep(s);
    if (!s.description) s.description = s.summary;
  }

  const title = opts.title ?? (trace.title || "Untitled lesson");
  const summary =
    steps.length === 0
      ? "Empty demonstration"
      : steps
          .slice(0, 3)
          .map((s) => s.summary)
          .join("; ");

  const lesson: Lesson = {
    version: LESSON_FORMAT_VERSION,
    lessonId: trace.id,
    title,
    summary,
    steps,
    params,
    stats: {
      eventCount: ordered.length,
      stepCount: steps.length,
      frameCount,
    },
  };

  assertLessonEventSeqs(lesson, ordered);
  return lesson;
}
