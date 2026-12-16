/**
 * Render AmorSkill → Agent Skills SKILL.md with {{param}} tokens.
 */

import type { AmorSkill, LessonParam, LessonStep } from "./schema";

function yamlEscape(s: string): string {
  if (/[:#\n"'{}[\],&*?|>!%@`]/.test(s) || s !== s.trim()) {
    return JSON.stringify(s);
  }
  return s;
}

function paramToken(id: string): string {
  return `{{${id}}}`;
}

function describeAction(step: LessonStep, params: LessonParam[]): string[] {
  const lines: string[] = [];
  for (const action of step.actions) {
    const target =
      action.target?.name ||
      action.target?.selector ||
      action.target?.role ||
      action.target?.axIdentifier;
    switch (action.action) {
      case "navigate": {
        const url = action.target?.url || step.urls[0] || "url";
        lines.push(`- Navigate to ${url}`);
        break;
      }
      case "click":
      case "double_click":
      case "right_click":
        lines.push(`- ${action.action.replace("_", " ")} ${target ? `“${target}”` : "the target"}`);
        break;
      case "type": {
        if (action.value?.redacted) {
          lines.push(`- Type a secret value into ${target ? `“${target}”` : "the field"} (never replay plaintext)`);
          break;
        }
        const param = action.value?.paramId
          ? params.find((p) => p.id === action.value?.paramId)
          : undefined;
        const shown = param
          ? paramToken(param.id)
          : action.value?.literal
            ? JSON.stringify(action.value.literal)
            : "text";
        lines.push(`- Type ${shown} into ${target ? `“${target}”` : "the field"}`);
        break;
      }
      case "key":
        lines.push(`- Press ${action.value?.literal || "key"}`);
        break;
      case "scroll":
        lines.push("- Scroll");
        break;
      case "drag":
        lines.push(`- Drag ${target ? `“${target}”` : "the target"}`);
        break;
      case "select":
        lines.push(`- Select in ${target ? `“${target}”` : "the control"}`);
        break;
      default: {
        const _exhaustive: never = action.action;
        void _exhaustive;
        break;
      }
    }
  }
  return lines;
}

/**
 * Generate skill.md from skill.json. Param literals are never written —
 * changing values appear only as {{id}} tokens.
 */
export function renderSkillMarkdown(skill: AmorSkill): string {
  const paramLine =
    skill.params.length === 0
      ? "No parameters."
      : `Substitute ${skill.params.map((p) => paramToken(p.id)).join(" and ")} from the user.`;

  const surfaceLine = skill.surfaces.includes("navigator")
    ? "Use Amor Navigator. Treat screenshots as a demonstration. Blue circles are annotations."
    : "Use desktop computer use when Screen Recording and Accessibility are ready. Treat screenshots as a demonstration. Blue circles are annotations.";

  const pre =
    skill.preconditions.length === 0
      ? ""
      : `\nPreconditions:\n${skill.preconditions.map((p) => `- ${p}`).join("\n")}\n`;

  const steps = skill.steps
    .map((step, i) => {
      const head = `${i + 1}. ${step.description || step.summary}`;
      const body = describeAction(step, skill.params);
      const narration = step.narration ? `\n   Narration: ${step.narration}` : "";
      return body.length ? `${head}\n${body.map((l) => `   ${l}`).join("\n")}${narration}` : `${head}${narration}`;
    })
    .join("\n");

  return [
    "---",
    `name: ${yamlEscape(skill.id)}`,
    `description: ${yamlEscape(skill.description)}`,
    "---",
    surfaceLine,
    paramLine,
    pre.trimEnd(),
    `Success: ${skill.success}`,
    "",
    "Steps:",
    steps,
    "",
  ]
    .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
    .join("\n");
}

/** Substitute {{param}} tokens with runtime values. Unknown tokens stay as-is. */
export function substituteSkillTokens(
  body: string,
  values: Record<string, string>,
): string {
  return body.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, id: string) => {
    if (Object.prototype.hasOwnProperty.call(values, id)) {
      return values[id]!;
    }
    return match;
  });
}

export function unresolvedTokens(body: string, params: LessonParam[]): string[] {
  const known = new Set(params.map((p) => p.id));
  const found = new Set<string>();
  for (const m of body.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)) {
    const id = m[1]!;
    if (!known.has(id)) found.add(id);
  }
  return [...found];
}
