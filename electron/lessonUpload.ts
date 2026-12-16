/**
 * Cloud-first lesson upload from the main process spool.
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LessonStopResult } from "./lessonRecorder";

export type UploadedCatalogLesson = {
  id: string;
  title: string;
  status: "captured" | "draft" | "reviewed" | "tested";
  surfaces: Array<"navigator" | "desktop">;
  startedAt: string;
  stoppedAt: string | null;
  durationMs: number;
  stepCount: number;
  frameCount: number;
  updatedAt: string;
  revision: number;
};

async function api<T>(
  baseURL: string,
  apiToken: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (!headers["Content-Type"] && !(init?.body instanceof Uint8Array) && !(init?.body instanceof Buffer)) {
    headers["Content-Type"] = "application/json";
  }
  if (apiToken) headers.Authorization = `Bearer ${apiToken}`;
  const res = await fetch(`${baseURL.replace(/\/$/, "")}${path}`, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(text.trim() || res.statusText || `HTTP ${res.status}`);
    }
  }
  if (!res.ok) {
    const errBody = body as { error?: { message?: string } } | null;
    throw new Error(errBody?.error?.message || text.trim() || `HTTP ${res.status}`);
  }
  return body as T;
}

export async function uploadLessonStopResult(
  baseURL: string,
  apiToken: string,
  result: LessonStopResult,
): Promise<UploadedCatalogLesson> {
  const startedAt = new Date(result.trace.startedAt).toISOString();
  const stoppedAt = result.trace.stoppedAt
    ? new Date(result.trace.stoppedAt).toISOString()
    : null;
  let catalog = await api<UploadedCatalogLesson>(
    baseURL,
    apiToken,
    `/api/v1/lessons/${encodeURIComponent(result.lessonId)}`,
    {
      method: "PUT",
      body: JSON.stringify({
        title: result.title,
        status: "captured",
        surfaces: result.trace.surfaces,
        startedAt,
        stoppedAt,
        durationMs: result.trace.durationMs,
        stepCount: result.lesson.stats.stepCount,
        frameCount: result.frameNames.length,
        trace: result.trace,
        events: result.eventsJsonl,
        lesson: result.lesson,
      }),
    },
  );

  for (const name of result.frameNames) {
    const bytes = readFileSync(join(result.spoolDir, "frames", name));
    const headers: Record<string, string> = {
      "Content-Type": name.endsWith(".png") ? "image/png" : "image/webp",
    };
    if (apiToken) headers.Authorization = `Bearer ${apiToken}`;
    const res = await fetch(
      `${baseURL.replace(/\/$/, "")}/api/v1/lessons/${encodeURIComponent(result.lessonId)}/frames/${encodeURIComponent(name)}`,
      { method: "PUT", headers, body: bytes },
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text.trim() || `Frame upload failed: ${name}`);
    }
    catalog = (await res.json()) as UploadedCatalogLesson;
  }

  writeFileSync(
    join(result.spoolDir, "catalog.json"),
    JSON.stringify(catalog, null, 2) + "\n",
  );
  writeFileSync(
    join(result.spoolDir, "sync.json"),
    JSON.stringify(
      { revision: catalog.revision, syncedAt: catalog.updatedAt, pending: false },
      null,
      2,
    ) + "\n",
  );
  return catalog;
}

export async function deleteLessonRemote(
  baseURL: string,
  apiToken: string,
  lessonId: string,
): Promise<void> {
  await api<void>(baseURL, apiToken, `/api/v1/lessons/${encodeURIComponent(lessonId)}`, {
    method: "DELETE",
  });
}

export async function listLessonsRemote(
  baseURL: string,
  apiToken: string,
): Promise<UploadedCatalogLesson[]> {
  const res = await api<{ lessons: UploadedCatalogLesson[] }>(
    baseURL,
    apiToken,
    "/api/v1/lessons",
  );
  return res.lessons || [];
}

export function listLocalLessonSummaries(sharedRoot: string): UploadedCatalogLesson[] {
  const root = join(sharedRoot, "lessons");
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        try {
          const catalog = JSON.parse(
            readFileSync(join(root, d.name, "catalog.json"), "utf8"),
          ) as UploadedCatalogLesson;
          return catalog;
        } catch {
          return null;
        }
      })
      .filter((x): x is UploadedCatalogLesson => !!x);
  } catch {
    return [];
  }
}
