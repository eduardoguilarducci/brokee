/**
 * Build a draft AmorSkill from a segmented lesson so Run works before Learn UI.
 */

import type { AmorSkill, Lesson } from "./schema";
import { renderSkillMarkdown } from "./skillMarkdown";

export function buildMechanicalSkill(lesson: Lesson): AmorSkill {
  const description =
    (lesson.summary || lesson.title || "Taught desktop task").slice(0, 1024) ||
    "Taught desktop task";
  return {
    version: 1,
    id: `skill-${lesson.lessonId}`,
    lessonId: lesson.lessonId,
    name: lesson.title || lesson.lessonId,
    description,
    surfaces: ["desktop"],
    mode: "adaptive",
    params: lesson.params,
    preconditions: [
      "macOS Screen Recording is granted to Amor.app",
      "macOS Accessibility is granted to Amor.app",
      "A lesson model is configured in Settings",
    ],
    steps: lesson.steps,
    success: `Complete the task demonstrated in “${lesson.title || lesson.lessonId}”.`,
    status: "draft",
  };
}

export function buildMechanicalSkillArtifacts(lesson: Lesson): {
  skill: AmorSkill;
  skillMarkdown: string;
} {
  const skill = buildMechanicalSkill(lesson);
  return { skill, skillMarkdown: renderSkillMarkdown(skill) };
}
