/**
 * Amor Lesson format — version 1 contracts.
 * Trace is immutable; lesson is reviewable; skill is approved for playback.
 */

import { z } from "zod";

export const LESSON_FORMAT_VERSION = 1 as const;
export const MAX_LESSON_DURATION_MS = 600_000;

export const LessonSurfaceSchema = z.enum(["navigator", "desktop"]);
export type LessonSurface = z.infer<typeof LessonSurfaceSchema>;

export const RecEventSourceSchema = z.enum(["navigator", "desktop", "voice", "user"]);
export type RecEventSource = z.infer<typeof RecEventSourceSchema>;

/** Known event types. Unknown strings are kept on disk and ignored by the segmenter. */
export const KnownRecEventTypeSchema = z.enum([
  "app.focus",
  "browser.navigate",
  "pointer.click",
  "pointer.double",
  "pointer.right",
  "pointer.drag",
  "pointer.scroll",
  "text.input",
  "key.press",
  "narration.segment",
  "marker",
]);
export type KnownRecEventType = z.infer<typeof KnownRecEventTypeSchema>;

export const BoundsSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export type Bounds = z.infer<typeof BoundsSchema>;

export const TargetSchema = z.object({
  url: z.string().optional(),
  role: z.string().optional(),
  name: z.string().optional(),
  selector: z.string().optional(),
  axIdentifier: z.string().optional(),
  bounds: BoundsSchema.optional(),
});
export type Target = z.infer<typeof TargetSchema>;

export const FrameRefSchema = z.object({
  file: z.string().min(1),
  width: z.number().positive(),
  height: z.number().positive(),
  scale: z.number().positive(),
});
export type FrameRef = z.infer<typeof FrameRefSchema>;

export const ViewportSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
});
export type Viewport = z.infer<typeof ViewportSchema>;

export const RedactionKindSchema = z.enum(["password", "payment", "government-id"]);
export type RedactionKind = z.infer<typeof RedactionKindSchema>;

export const RedactedValueSchema = z.object({
  redacted: z.literal(true),
  kind: RedactionKindSchema,
});
export type RedactedValue = z.infer<typeof RedactedValueSchema>;

export const RecEventSchema = z.object({
  seq: z.number().int().nonnegative(),
  tMs: z.number().nonnegative(),
  epochMs: z.number().nonnegative(),
  source: RecEventSourceSchema,
  /** Known types are listed in KnownRecEventTypeSchema; others are preserved. */
  type: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
});
export type RecEvent = z.infer<typeof RecEventSchema>;

export const TraceManifestSchema = z.object({
  version: z.literal(LESSON_FORMAT_VERSION),
  id: z.string().min(1),
  title: z.string(),
  startedAt: z.number().nonnegative(),
  stoppedAt: z.number().nullable(),
  durationMs: z.number().nonnegative(),
  platform: z.string().min(1),
  appVersion: z.string().min(1),
  maxDurationMs: z.literal(MAX_LESSON_DURATION_MS),
  surfaces: z.array(LessonSurfaceSchema).min(1),
});
export type TraceManifest = z.infer<typeof TraceManifestSchema>;

export const StepBoundarySchema = z.enum(["start", "app-change", "url-change", "marker"]);
export type StepBoundary = z.infer<typeof StepBoundarySchema>;

export const LessonActionKindSchema = z.enum([
  "click",
  "double_click",
  "right_click",
  "drag",
  "scroll",
  "type",
  "key",
  "navigate",
  "select",
]);
export type LessonActionKind = z.infer<typeof LessonActionKindSchema>;

export const LessonActionValueSchema = z.object({
  literal: z.string().optional(),
  paramId: z.string().optional(),
  redacted: z.boolean().optional(),
});
export type LessonActionValue = z.infer<typeof LessonActionValueSchema>;

export const LessonActionSchema = z.object({
  eventSeq: z.number().int().nonnegative(),
  action: LessonActionKindSchema,
  target: TargetSchema.optional(),
  value: LessonActionValueSchema.optional(),
  point: z
    .object({
      x: z.number(),
      y: z.number(),
      viewport: ViewportSchema,
    })
    .optional(),
  frames: z.array(z.string()),
});
export type LessonAction = z.infer<typeof LessonActionSchema>;

export const LessonStepSchema = z.object({
  index: z.number().int().nonnegative(),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  boundary: StepBoundarySchema,
  app: z.string().optional(),
  urls: z.array(z.string()),
  summary: z.string(),
  description: z.string(),
  actions: z.array(LessonActionSchema),
  narration: z.string().optional(),
});
export type LessonStep = z.infer<typeof LessonStepSchema>;

export const LessonParamSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  /** Omitted when the source value was redacted. */
  example: z.string().optional(),
  secret: z.boolean(),
});
export type LessonParam = z.infer<typeof LessonParamSchema>;

export const LessonSchema = z.object({
  version: z.literal(LESSON_FORMAT_VERSION),
  lessonId: z.string().min(1),
  title: z.string(),
  summary: z.string(),
  steps: z.array(LessonStepSchema),
  params: z.array(LessonParamSchema),
  stats: z.object({
    eventCount: z.number().int().nonnegative(),
    stepCount: z.number().int().nonnegative(),
    frameCount: z.number().int().nonnegative(),
  }),
});
export type Lesson = z.infer<typeof LessonSchema>;

export const CatalogLessonStatusSchema = z.enum([
  "captured",
  "draft",
  "reviewed",
  "tested",
]);
export type CatalogLessonStatus = z.infer<typeof CatalogLessonStatusSchema>;

export const CatalogLessonSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  status: CatalogLessonStatusSchema,
  surfaces: z.array(LessonSurfaceSchema).min(1),
  startedAt: z.string().min(1),
  stoppedAt: z.string().nullable(),
  durationMs: z.number().nonnegative(),
  stepCount: z.number().int().nonnegative(),
  frameCount: z.number().int().nonnegative(),
  updatedAt: z.string().min(1),
  revision: z.number().int().nonnegative(),
});
export type CatalogLesson = z.infer<typeof CatalogLessonSchema>;

export const SkillStatusSchema = z.enum(["draft", "reviewed", "tested"]);
export type SkillStatus = z.infer<typeof SkillStatusSchema>;

export const AmorSkillSchema = z.object({
  version: z.literal(LESSON_FORMAT_VERSION),
  id: z.string().min(1),
  lessonId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1).max(1024),
  surfaces: z.array(LessonSurfaceSchema).min(1),
  mode: z.literal("adaptive"),
  params: z.array(LessonParamSchema),
  preconditions: z.array(z.string()),
  steps: z.array(LessonStepSchema),
  success: z.string(),
  status: SkillStatusSchema,
});
export type AmorSkill = z.infer<typeof AmorSkillSchema>;

export const LessonSyncStateSchema = z.object({
  revision: z.number().int().nonnegative(),
  syncedAt: z.string().nullable(),
  pending: z.boolean(),
});
export type LessonSyncState = z.infer<typeof LessonSyncStateSchema>;

/** Reject a lesson whose actions cite eventSeq values absent from the trace. */
export function assertLessonEventSeqs(
  lesson: Lesson,
  events: readonly RecEvent[],
): void {
  const known = new Set(events.map((e) => e.seq));
  for (const step of lesson.steps) {
    for (const action of step.actions) {
      if (!known.has(action.eventSeq)) {
        throw new Error(
          `Lesson cites missing eventSeq ${action.eventSeq} in step ${step.index}`,
        );
      }
    }
  }
}

export function parseRecEvent(raw: unknown): RecEvent {
  return RecEventSchema.parse(raw);
}

export function parseTraceManifest(raw: unknown): TraceManifest {
  return TraceManifestSchema.parse(raw);
}

export function parseLesson(raw: unknown): Lesson {
  return LessonSchema.parse(raw);
}

export function parseAmorSkill(raw: unknown): AmorSkill {
  return AmorSkillSchema.parse(raw);
}

export function parseCatalogLesson(raw: unknown): CatalogLesson {
  return CatalogLessonSchema.parse(raw);
}

export function isKnownRecEventType(type: string): type is KnownRecEventType {
  return KnownRecEventTypeSchema.safeParse(type).success;
}
