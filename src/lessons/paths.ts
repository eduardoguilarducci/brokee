/**
 * Lesson directory shapes.
 * Hub owns the saved copy under data/lessons/<id>.
 * Desktop cache mirrors under ~/OpenBot/Shared/lessons/<id>.
 *
 * Pure path helpers (no Node imports) so the contract stays usable in the renderer.
 */

export const LESSONS_DIR_NAME = "lessons";
export const LESSONS_INDEX_NAME = "lessons.json";

function joinPath(...parts: string[]): string {
  return parts
    .filter((p) => p.length > 0)
    .join("/")
    .replace(/\/{2,}/g, "/");
}

/** Hub-relative index path beside bots.json (…/data/lessons.json). */
export function hubLessonsIndexPath(dataDir: string): string {
  return joinPath(dataDir, LESSONS_INDEX_NAME);
}

/** Hub directory for one lesson: …/data/lessons/<id>. */
export function hubLessonDir(dataDir: string, lessonId: string): string {
  return joinPath(dataDir, LESSONS_DIR_NAME, lessonId);
}

/** Desktop cache root: ~/OpenBot/Shared/lessons. */
export function cacheLessonsRoot(sharedRoot: string): string {
  return joinPath(sharedRoot, LESSONS_DIR_NAME);
}

/** Desktop cache for one lesson. This is a mirror, not the saved copy. */
export function lessonDir(sharedRoot: string, lessonId: string): string {
  return joinPath(cacheLessonsRoot(sharedRoot), lessonId);
}

export function lessonFramesDir(lessonRoot: string): string {
  return joinPath(lessonRoot, "frames");
}

export function lessonTracePath(lessonRoot: string): string {
  return joinPath(lessonRoot, "trace.json");
}

export function lessonEventsPath(lessonRoot: string): string {
  return joinPath(lessonRoot, "events.jsonl");
}

export function lessonNarrationPath(lessonRoot: string): string {
  return joinPath(lessonRoot, "narration.jsonl");
}

export function lessonDocumentPath(lessonRoot: string): string {
  return joinPath(lessonRoot, "lesson.json");
}

export function lessonSkillJsonPath(lessonRoot: string): string {
  return joinPath(lessonRoot, "skill.json");
}

export function lessonSkillMarkdownPath(lessonRoot: string): string {
  return joinPath(lessonRoot, "skill.md");
}

export function lessonSyncPath(lessonRoot: string): string {
  return joinPath(lessonRoot, "sync.json");
}

/** Frame filename for an event seq (before/after). PNG on disk (Electron NativeImage). */
export function frameFileName(seq: number, side: "before" | "after"): string {
  return `${String(seq).padStart(4, "0")}-${side}.png`;
}
