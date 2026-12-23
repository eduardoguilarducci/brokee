import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, existsSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleWork } from "../src/watch/sampleWork";
import type { WatchEvent } from "../src/watch/types";
import { WorkdayRecorder, type CaptureSource, type RawAction } from "./workdayRecorder";
import type { KeyBox } from "./watchVault";

const root = mkdtempSync(join(tmpdir(), "amor-workday-"));
const box: KeyBox = {
  available: () => true,
  seal: (p) => Buffer.from(p).reverse(),
  open: (b) => Buffer.from(b).reverse().toString(),
};

class FakeSource implements CaptureSource {
  act: ((a: RawAction) => void) | null = null;
  get on(): boolean {
    return this.act !== null;
  }
  why: string | null = null;
  blocked = () => this.why;
  start = (cb: (a: RawAction) => void) => {
    this.act = cb;
  };
  stop = () => {
    this.act = null;
  };
  send(a: RawAction) {
    assert.ok(this.act, "recording is on");
    this.act(a);
  }
  picture = async () => Buffer.from("JPEG-PICTURE");
}

function everything(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => readFileSync(join(f.parentPath, f.name), "latin1"))
    .join("\n");
}

try {
  let now = new Date(2026, 11, 14, 9).getTime();
  const source = new FakeSource();
  const make = () => new WorkdayRecorder({ root, source, box, now: () => now });
  let rec = make();
  const click = (label: string, app = "Google Chrome", url = "https://crm.example/contacts"): RawAction => ({ kind: "click", app, url, role: "AXButton", label });

  // A start that can't work costs nothing.
  source.why = "no permission";
  assert.throws(() => rec.start(), /no permission/);
  assert.equal(rec.status().phase, "idle");
  source.why = null;

  rec.start();
  assert.equal(rec.status().phase, "recording");
  source.send(click("Search"));
  source.send({ kind: "type", app: "Google Chrome", url: "https://crm.example/contacts?q=zzz", role: "AXTextField", label: "Search", text: "305-555-0142" });
  source.send({ kind: "type", app: "Google Chrome", role: "AXTextField", label: "Password", text: "hunter2-very-secret" });
  source.send({ kind: "type", app: "Google Chrome", role: "AXTextField", label: "Field 9", text: "123-45-6789" });
  source.send({ kind: "type", app: "Google Chrome", role: "AXTextField", label: "Pin", text: "", secure: true });
  source.send(click("Chat with Ana", "WhatsApp", ""));
  source.send(click("Reveal password", "1Password", ""));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(rec.status().actions, 5, "private apps leave no trace, not even a count");
  const disk = everything(root);
  for (const s of ["305-555-0142", "3055550142", "hunter2", "123-45-6789", "Search", "crm.example", "JPEG-PICTURE", "WhatsApp"]) {
    assert.ok(!disk.replace(readFileSync(join(root, "current", "state.json"), "latin1"), "").includes(s), `${s} is readable on disk`);
  }
  assert.equal(statSync(join(root, "current", "events.sealed")).mode & 0o077, 0, "only this user can open the file");
  assert.equal(rec.frame("1")?.toString(), "JPEG-PICTURE");
  assert.equal(rec.frame("../../settings"), null);

  // Pause, hold and private list.
  rec.pause();
  assert.equal(source.on, false);
  rec.resume();
  rec.hold("lesson");
  rec.hold("run");
  rec.release("lesson");
  assert.equal(source.on, false, "still held by the run");
  rec.release("run");
  assert.ok(source.on);
  rec.setPrivateApps(["crm.example"]);
  source.send(click("Search"));
  assert.equal(rec.status().actions, 5);
  rec.setPrivateApps(["1Password"]);

  // Restart in the middle: it carries on, with the same key and settings.
  source.send(click("Before restart"));
  rec.shutdown();
  appendFileSync(join(root, "current", "events.sealed"), "dGhpcyBpcyBicm9rZW4=\nhalf-a-li");
  rec = make();
  assert.equal(source.on, false);
  rec.resumeAfterLaunch();
  assert.ok(source.on, "recording continues after a restart");
  assert.equal(rec.status().actions, 6);
  assert.deepEqual(rec.status().privateApps, ["1Password"]);

  // Permission revoked while closed: paused with a reason, not lost.
  rec.shutdown();
  source.why = "Grant Screen Recording";
  rec = make();
  rec.resumeAfterLaunch();
  assert.equal(rec.status().phase, "paused");
  assert.match(rec.status().note ?? "", /Grant Screen Recording/);
  assert.throws(() => rec.resume(), /Grant/);
  assert.equal(rec.status().phase, "paused");
  source.why = null;
  rec.deleteAll();
  assert.ok(!existsSync(join(root, "current")));

  // Three workdays go through the real recorder, storage and learner.
  const { events, quotes } = sampleWork(7);
  const replay = (e: WatchEvent): RawAction => ({
    kind: e.kind, app: e.app, url: e.place ? `https://${e.place.replace(":id", "4711")}` : null, role: e.role, label: e.label, key: e.key,
    text: e.value ? { phone: `305555${e.value.fp!.replace(/\D/g, "").padEnd(4, "0").slice(0, 4)}`, name: "Ana Perez", email: "a@b.example", date: "01/02/1980" }[e.value.shape as string] ?? "AG-4471" : undefined,
  });
  now = events[0]!.at - 1000;
  rec.start();
  let day = new Date(now).getDate();
  for (const e of events) {
    now = e.at;
    if (new Date(now).getDate() !== day) {
      day = new Date(now).getDate();
      rec.tick();
      assert.equal(rec.status().phase, "recording", "keeps going for three days");
    }
    source.send(replay(e));
  }
  assert.equal(rec.status().day, 3);
  now += 14 * 3_600_000;
  rec.tick();
  assert.equal(rec.status().phase, "ended", "stops by itself after the third day");
  assert.equal(source.on, false);
  const learned = await rec.learn(null);
  const quote = learned.find((w) => w.steps.some((s) => s.label === "Save quote"))!;
  assert.ok(quote.runs >= quotes * 0.8, `${quote.runs} of ${quotes}`);
  assert.equal(rec.status().phase, "learned");

  // Raw data goes after a week by itself; what was learned stays, also after a restart.
  now += 8 * 86_400_000;
  rec = make();
  rec.resumeAfterLaunch();
  assert.equal(rec.status().rawDeleted, true);
  assert.ok(!existsSync(join(root, "current", "events.sealed")));
  assert.equal(rec.learned().length, learned.length);
  await assert.rejects(rec.learn(null), /no recording/);
  assert.equal(rec.dismiss(quote.id).length, learned.length - 1);

  // Deleting while the model is still answering doesn't bring anything back.
  rec.start();
  for (const e of events) {
    now = e.at;
    source.send(replay(e));
  }
  const slow = rec.learn({ preset: "openai", model: "m", baseURL: "https://x.example", apiKey: "k" }, (async () => {
    await new Promise((r) => setTimeout(r, 30));
    return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }));
  }) as typeof fetch);
  rec.deleteAll();
  assert.deepEqual(await slow, []);
  assert.ok(!existsSync(join(root, "current")));
  assert.equal(rec.status().phase, "idle");
  console.log("workday recorder tests ok");
} finally {
  rmSync(root, { recursive: true, force: true });
}
