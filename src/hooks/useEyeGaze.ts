import { useEffect, useRef, type RefObject } from "react";
import { getGazeCursor, subscribeGazeCursor } from "../hotui/gazeCursor";

type Point = { x: number; y: number };

type GazeMood = "idle" | "listening" | "thinking" | "speaking" | "error";

type Options = {
  enabled?: boolean;
  mood?: GazeMood;
};

/* Thin Grok-like marks — use height so gaze still travels across the face */
const MAX_OFFSET_RATIO = 0.42;
const FOLLOW_EASING = 0.22;
const THINK_BIAS_Y = -0.35;
const ERROR_RANGE_SCALE = 0.45;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function maxOffsetFor(eye: HTMLElement, mood: GazeMood): number {
  const radius = Math.max(eye.clientWidth, eye.clientHeight) * 0.55;
  const base = radius * MAX_OFFSET_RATIO;
  return mood === "error" ? base * ERROR_RANGE_SCALE : base;
}

function targetOffset(
  eye: HTMLElement,
  cursor: Point,
  mood: GazeMood,
): Point {
  const rect = eye.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const dx = cursor.x - cx;
  const dy = cursor.y - cy;
  const max = maxOffsetFor(eye, mood);
  // Normalize against a soft visual range so nearby motion feels lively
  // without snapping to the sclera edge immediately.
  const reach = Math.max(120, Math.hypot(window.innerWidth, window.innerHeight) * 0.22);
  let x = clamp(dx / reach, -1, 1) * max;
  let y = clamp(dy / reach, -1, 1) * max;
  if (mood === "thinking") {
    y += max * THINK_BIAS_Y;
    y = clamp(y, -max, max);
  }
  return { x, y };
}

/**
 * Drives pupil CSS vars (--gaze-x / --gaze-y) so eyes track the pointer.
 * Cursor sampling is shared window-wide (see hotui/gazeCursor) so N avatars
 * do not each hammer companion:cursor-client-point.
 */
export function useEyeGaze(
  rootRef: RefObject<HTMLElement | null>,
  options: Options = {},
): void {
  const { enabled = true, mood = "idle" } = options;
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !enabled) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;

    const eyes = Array.from(root.querySelectorAll<HTMLElement>("[data-eye]"));
    if (eyes.length === 0) return;

    root.classList.add("gazing");

    let raf = 0;
    let alive = true;
    const current = eyes.map(() => ({ x: 0, y: 0 }));

    const apply = () => {
      const cursor = getGazeCursor();
      if (!cursor) return;
      const m = moodRef.current;
      eyes.forEach((eye, i) => {
        const target = targetOffset(eye, cursor, m);
        const cur = current[i]!;
        cur.x += (target.x - cur.x) * FOLLOW_EASING;
        cur.y += (target.y - cur.y) * FOLLOW_EASING;
        if (Math.abs(cur.x) < 0.05) cur.x = 0;
        if (Math.abs(cur.y) < 0.05) cur.y = 0;
        eye.style.setProperty("--gaze-x", `${cur.x.toFixed(2)}px`);
        eye.style.setProperty("--gaze-y", `${cur.y.toFixed(2)}px`);
      });
    };

    const tick = () => {
      if (!alive) return;
      apply();
      raf = requestAnimationFrame(tick);
    };

    const unsub = subscribeGazeCursor(() => {
      /* sampler notifies; rAF applies easing */
    });
    raf = requestAnimationFrame(tick);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      unsub();
      root.classList.remove("gazing");
      for (const eye of eyes) {
        eye.style.removeProperty("--gaze-x");
        eye.style.removeProperty("--gaze-y");
      }
    };
  }, [enabled, rootRef]);
}
