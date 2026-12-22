/**
 * Workday learning: what Amor keeps while it watches a few days of work, and
 * what it learns from it.
 *
 * An event says WHICH control was used, never WHAT was typed. Typed text becomes
 * a shape ("phone", "date") and a keyed fingerprint, which is enough to tell a
 * value that changes from one that is always the same.
 */

export type ValueShape = "email" | "phone" | "date" | "zip" | "money" | "number" | "vin" | "name" | "text" | "pasted";

export type WatchValue = {
  shape: ValueShape;
  /** Keyed hash of the typed text. Null when it could not or must not be compared. */
  fp: string | null;
};

export type WatchKind = "click" | "double" | "right" | "type" | "paste" | "key";

export type WatchEvent = {
  at: number;
  kind: WatchKind;
  app: string;
  /** Web pages: host and path, ids replaced, no query string. */
  place?: string;
  role?: string;
  label?: string;
  /** Key chord, for kind "key". */
  key?: string;
  value?: WatchValue;
  /** The field holds a password, card or government id. Nothing about the value is kept. */
  secret?: boolean;
  /** Encrypted picture of the active window at that moment. */
  frame?: string;
};

export type WorkflowParam = {
  id: string;
  name: string;
  shape: ValueShape;
  /** The same value was used every time it was seen. */
  alwaysSame: boolean;
  secret: boolean;
};

export type LearnedStep = {
  kind: WatchKind;
  app: string;
  place?: string;
  role?: string;
  /** Missing when the control had no name, or its name changes from run to run. */
  label?: string;
  key?: string;
  /** The typed value, or the item picked from a list. */
  paramId?: string;
  /** Share of the runs that had this step, 0 to 1. */
  seenIn: number;
  /** Saves, sends, pays or deletes. Amor stops here and the person does it. */
  consequential: boolean;
};

export type LearnedWorkflow = {
  id: string;
  title: string;
  description: string;
  steps: LearnedStep[];
  params: WorkflowParam[];
  /** Times it was seen, on how many days, and the hands-on time it took. */
  runs: number;
  days: number;
  minutesTotal: number;
  medianSeconds: number;
  confidence: "high" | "medium" | "low";
  /** Pictures from the cleanest run, one per step where there was one. */
  frames: string[];
  exampleStartedAt: number;
  /** The model's opinion; null when no model was asked. */
  looksLikeWork: boolean | null;
  namedBy: "model" | "rules";
};
