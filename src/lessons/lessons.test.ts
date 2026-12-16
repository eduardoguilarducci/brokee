import assert from "node:assert/strict";
import {
  assertLessonEventSeqs,
  buildLesson,
  buildMechanicalSkill,
  classifySecretField,
  classifySecretText,
  frameFileName,
  hubLessonDir,
  hubLessonsIndexPath,
  lessonDir,
  MAX_LESSON_DURATION_MS,
  parseAmorSkill,
  parseLesson,
  redactEventForCapture,
  renderSkillMarkdown,
  substituteSkillTokens,
  unresolvedTokens,
  type AmorSkill,
  type Lesson,
  type RecEvent,
  type TraceManifest,
} from "./index";

const startedAt = 1_700_000_000_000;

const trace: TraceManifest = {
  version: 1,
  id: "lesson-carrier-quote",
  title: "Pull carrier quote",
  startedAt,
  stoppedAt: startedAt + 45_000,
  durationMs: 45_000,
  platform: "darwin",
  appVersion: "0.1.0",
  maxDurationMs: MAX_LESSON_DURATION_MS,
  surfaces: ["navigator"],
};

function ev(
  seq: number,
  type: string,
  tMs: number,
  payload: Record<string, unknown>,
  source: RecEvent["source"] = "navigator",
): RecEvent {
  return {
    seq,
    tMs,
    epochMs: startedAt + tMs,
    source,
    type,
    payload,
  };
}

const fixtureEvents: RecEvent[] = [
  ev(0, "browser.navigate", 0, {
    url: "https://carrier.example/intake",
    title: "Carrier intake",
    beforeFrame: "0000-before.webp",
    afterFrame: "0000-after.webp",
  }),
  ev(1, "pointer.click", 2_000, {
    x: 120,
    y: 80,
    viewport: { width: 1280, height: 720 },
    frame: { file: "0001-before.webp", width: 1280, height: 720, scale: 1 },
    afterFrame: "0001-after.webp",
    target: { role: "button", name: "New quote", selector: "#new-quote", url: "https://carrier.example/intake" },
  }),
  ev(2, "marker", 5_000, { note: "this premium changes every call" }, "user"),
  ev(3, "text.input", 6_000, {
    text: "150.00",
    x: 400,
    y: 300,
    viewport: { width: 1280, height: 720 },
    frame: { file: "0003-before.webp", width: 1280, height: 720, scale: 1 },
    afterFrame: "0003-after.webp",
    target: { role: "textbox", name: "Premium", selector: "#premium" },
  }),
  ev(4, "narration.segment", 6_500, { text: "I always enter the monthly premium here" }, "voice"),
  ev(5, "text.input", 8_000, {
    text: "hunter2",
    inputType: "password",
    role: "password",
    fieldName: "portal-password",
    viewport: { width: 1280, height: 720 },
    target: { role: "textbox", name: "Password", selector: "#password" },
  }),
  ev(6, "pointer.click", 10_000, {
    x: 1100,
    y: 640,
    viewport: { width: 1280, height: 720 },
    frame: { file: "0006-before.webp", width: 1280, height: 720, scale: 1 },
    afterFrame: "0006-after.webp",
    target: { role: "button", name: "Submit", selector: "#submit" },
  }),
  ev(7, "future.unknown", 11_000, { whatever: true }),
];

// --- redaction ---
assert.equal(classifySecretText("4111-1111-1111-1111"), "payment");
assert.equal(classifySecretText("123-45-6789"), "government-id");
assert.equal(classifySecretText("150.00"), null);
assert.equal(classifySecretField({ type: "password" }), "password");
assert.equal(classifySecretField({ autocomplete: "cc-number" }), "payment");

const secretRaw = fixtureEvents[5]!;
const secretRedacted = redactEventForCapture(secretRaw);
assert.equal(secretRedacted.payload.text, undefined, "password plaintext stripped");
assert.deepEqual(secretRedacted.payload.redacted, { redacted: true, kind: "password" });
assert.equal(secretRaw.payload.text, "hunter2", "input event not mutated");

const cardEv = redactEventForCapture(
  ev(99, "text.input", 0, { text: "4111111111111111", target: { role: "textbox", name: "Card" } }),
);
assert.deepEqual(cardEv.payload.redacted, { redacted: true, kind: "payment" });

const secretNarration = redactEventForCapture(
  ev(98, "narration.segment", 0, { text: "my password is hunter2", secret: true }, "voice"),
);
assert.equal(secretNarration.payload.text, "");
assert.deepEqual(secretNarration.payload.redacted, { redacted: true, kind: "password" });

// --- segment ---
const captureEvents = fixtureEvents.map((e) =>
  e.type === "text.input" && e.payload.inputType === "password" ? redactEventForCapture(e) : e,
);

const lesson = buildLesson(trace, captureEvents);
assert.equal(lesson.lessonId, "lesson-carrier-quote");
assert.ok(lesson.steps.length >= 2, `expected multiple steps, got ${lesson.steps.length}`);
assert.ok(
  lesson.params.some((p) => p.id.includes("premium") || p.example === "150.00"),
  `expected premium param from marker, got ${JSON.stringify(lesson.params)}`,
);

const premiumAction = lesson.steps.flatMap((s) => s.actions).find((a) => a.value?.literal === "150.00");
assert.ok(premiumAction?.value?.paramId, "typed premium linked to param");

const passwordAction = lesson.steps.flatMap((s) => s.actions).find((a) => a.value?.redacted);
assert.ok(passwordAction, "redacted password action present");
assert.equal(passwordAction?.value?.literal, undefined, "no password literal in lesson");

const narrated = lesson.steps.find((s) => s.narration?.includes("monthly premium"));
assert.ok(narrated, "narration attached to a step");

assert.ok(
  !lesson.steps.some((s) => s.actions.some((a) => a.eventSeq === 7)),
  "unknown event type ignored by segmenter",
);

parseLesson(lesson);

const badLesson: Lesson = {
  ...lesson,
  steps: [
    {
      ...lesson.steps[0]!,
      actions: [{ eventSeq: 9999, action: "click", frames: [] }],
    },
  ],
};
assert.throws(
  () => assertLessonEventSeqs(badLesson, captureEvents),
  /missing eventSeq 9999/,
);

// --- skill markdown ---
const skill: AmorSkill = {
  version: 1,
  id: "pull-carrier-quote",
  lessonId: lesson.lessonId,
  name: "Pull carrier quote",
  description: "Open the carrier portal, fill the intake from the call, and return the quote id.",
  surfaces: ["navigator"],
  mode: "adaptive",
  params: lesson.params,
  preconditions: ["Carrier portal is signed in"],
  steps: lesson.steps,
  success: "A quote id is visible on the page",
  status: "reviewed",
};
parseAmorSkill(skill);

const md = renderSkillMarkdown(skill);
assert.ok(md.startsWith("---\nname: pull-carrier-quote\n"), "frontmatter name");
assert.ok(md.includes("Amor Navigator"), "navigator surface");
assert.ok(md.includes("Blue circles are annotations"), "annotation note");
for (const p of skill.params) {
  assert.ok(md.includes(`{{${p.id}}}`), `token {{${p.id}}}`);
  if (p.example) {
    assert.ok(!md.includes(p.example), `literal ${p.example} must not appear in skill.md`);
  }
}
assert.equal(unresolvedTokens(md, skill.params).length, 0);

const mechanical = buildMechanicalSkill({
  ...lesson,
  title: "Desktop demo",
});
assert.equal(mechanical.surfaces[0], "desktop");
assert.equal(mechanical.status, "draft");
assert.equal(mechanical.lessonId, lesson.lessonId);
const mechMd = renderSkillMarkdown(mechanical);
assert.ok(mechMd.includes("desktop computer use"), "desktop skill surface line");

const filled = substituteSkillTokens("Premium {{premium}} for {{customer_name}}", {
  premium: "85",
  customer_name: "Maria",
});
assert.equal(filled, "Premium 85 for Maria");
assert.equal(substituteSkillTokens("keep {{unknown}}", {}), "keep {{unknown}}");

// --- paths ---
assert.equal(hubLessonsIndexPath("/var/voicee/data"), "/var/voicee/data/lessons.json");
assert.equal(hubLessonDir("/var/voicee/data", "abc"), "/var/voicee/data/lessons/abc");
assert.equal(lessonDir("/Users/me/OpenBot/Shared", "abc"), "/Users/me/OpenBot/Shared/lessons/abc");
assert.equal(frameFileName(7, "before"), "0007-before.png");

console.log("lessons.test.ts: ok");
