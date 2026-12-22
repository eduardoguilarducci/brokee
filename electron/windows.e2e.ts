/**
 * Runs on a real Windows desktop, inside Electron (npm run test:windows):
 * records someone using a desktop app, learns the task, and does it again.
 */
import { app, nativeImage } from "electron";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { safeStorage } from "electron";
import { RunGuard } from "../src/watch/guard";
import { buildLearnedLesson } from "../src/watch/learned";
import { DesktopHost, type DesktopNode } from "./desktopControl";
import { WinDesktop } from "./winDesktop";
import { WorkdayCapture } from "./workdayCapture";
import { WorkdayRecorder } from "./workdayRecorder";
import { WorkdayService } from "./workdayService";

const root = mkdtempSync(join(tmpdir(), "amor-win-"));
app.setPath("userData", join(root, "user"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const children: ChildProcess[] = [];
const step = (s: string) => console.log(`ok  ${s}`);

function find(nodes: DesktopNode[], role: string, name: string | RegExp): DesktopNode | undefined {
  for (const n of nodes) {
    if (n.role === role && (typeof name === "string" ? n.name === name : name.test(n.name))) return n;
    const hit = find(n.children ?? [], role, name);
    if (hit) return hit;
  }
  return undefined;
}

async function until<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  let last: unknown;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      last = err;
    }
    await sleep(300);
  }
  throw new Error(`Timed out: ${what}${last ? ` (${String(last)})` : ""}`);
}

async function main(): Promise<void> {
  assert.equal(process.platform, "win32");
  const win = WinDesktop.shared();
  const t0 = Date.now();
  await win.start();
  step(`helper started in ${Date.now() - t0} ms`);

  // ——— a desktop app ———
  const log = join(root, "crm.log");
  writeFileSync(log, "");
  const lines = () => readFileSync(log, "utf8").split(/\r?\n/).filter(Boolean);
  children.push(spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(process.cwd(), "test/windows/crm-form.ps1"), "-Log", log], { windowsHide: false, stdio: "inherit" }));
  await until("the test app opens", async () => (await win.windows()).some((w) => w.title === "BayDesk test"));
  await win.focus({ window: "BayDesk test" });
  const shot = await win.snapshot();
  const phone = find(shot.tree, "TextField", "Phone");
  const pass = find(shot.tree, "TextField", "Password");
  assert.ok(phone?.bounds && pass?.bounds, JSON.stringify(shot.tree));
  step(`reads the app “${shot.app}”, window “${shot.window}”`);

  const recorder = new WorkdayRecorder({
    root: join(root, "watch"),
    source: new WorkdayCapture(),
    box: {
      available: () => safeStorage.isEncryptionAvailable(),
      seal: (p) => safeStorage.encryptString(p),
      open: (b) => safeStorage.decryptString(b),
    },
  });
  recorder.setPrivateApps(["1Password"]);
  recorder.start();

  // Real mouse and keyboard input, the way a person gives it.
  const click = async (n: DesktopNode) => {
    await win.act({ type: "click_xy", x: n.bounds!.x + n.bounds!.width / 2, y: n.bounds!.y + n.bounds!.height / 2 });
    await sleep(150);
  };
  const type = async (text: string) => {
    for (const ch of text) await win.act({ type: "press", keys: ch });
    await sleep(100);
  };
  const button = (name: string) => find(shot.tree, "Button", name)!;
  const numbers = ["3055550101", "3055550102", "3055550103", "3055550104"];
  for (const n of numbers) {
    await click(phone);
    await type(n);
    await click(button("Look up"));
    await click(pass);
    await type("hunter2");
    await click(button("Get rates"));
    await click(button("Save quote"));
    await sleep(3200);
  }
  assert.deepEqual(lines(), numbers.flatMap((n) => [`lookup:${n}`, "rates", "saved"]), "the input reached the app");
  recorder.end();
  await sleep(500);
  assert.ok(recorder.status().actions >= 4 * 7, `recorded ${recorder.status().actions} actions`);
  step(`recorded ${recorder.status().actions} actions of 4 runs`);

  const [task, ...others] = await recorder.learn(null);
  assert.ok(task, "a task was found");
  console.log(task.steps.map((s) => `      ${s.kind} ${s.role ?? ""} ${s.label ?? ""} ${s.paramId ?? ""}`).join("\n"));
  assert.equal(others.length, 0);
  assert.equal(task.runs, 4);
  const typed = task.steps.filter((s) => s.kind === "type");
  assert.deepEqual(typed.map((s) => s.label), ["Phone", "Password"]);
  assert.equal(task.params.find((p) => p.id === typed[0]!.paramId)?.shape, "phone");
  assert.equal(task.params.find((p) => p.id === typed[1]!.paramId)?.secret, true, "the password field is known as one");
  assert.equal(task.steps.at(-1)!.label, "Save quote");
  assert.ok(task.steps.at(-1)!.consequential);
  assert.ok(task.steps.every((s) => s.kind !== "double"), "quick clicks in two places are not a double-click");
  step("learned the task from it");

  assert.ok(task.frames.length > 0, "pictures were taken");
  const jpeg = recorder.frame(task.frames[0]!);
  assert.ok(jpeg && jpeg.length > 2000 && jpeg[0] === 0xff, "the picture opens");
  const picture = nativeImage.createFromBuffer(jpeg);
  const pixels = picture.toBitmap();
  const shades = new Set<number>();
  for (let i = 0; i < pixels.length; i += 4) shades.add(pixels[i]! >> 3);
  assert.ok(shades.size > 8, "the picture isn't blank");
  assert.ok(Math.abs(picture.getSize().width - 520) < 40, `the picture is of the window: ${JSON.stringify(picture.getSize())}`);
  console.log(`PICTURE ${jpeg.toString("base64")}`);
  step(`took ${task.frames.length} pictures of the window`);

  // ——— run it ———
  const skill = buildLearnedLesson(task, { lessonId: "learned-win", title: "Quote", now: Date.now() }).skillMarkdown;
  assert.match(skill, /STOP\. Do not click “Save quote”/);
  writeFileSync(log, "");
  const host = new DesktopHost();
  const guard = new RunGuard(false);
  const call = async (tool: string, args: Record<string, unknown> = {}) => {
    const name = `amor_desktop__${tool}`;
    const refused = guard.check(name, args);
    if (refused) return { refused, revision: 0, tree: [] as DesktopNode[] };
    const text = (await host.handleTool(name, args)).text!;
    guard.saw(name, text);
    return { refused: null, ...(JSON.parse(text) as { revision: number; tree: DesktopNode[] }) };
  };
  let s = await call("focus", { window: "BayDesk test" });
  s = await call("act", { revision: s.revision, action: { type: "type", ref: find(s.tree, "TextField", "Phone")!.ref, text: "3055550199" } });
  assert.equal(find(s.tree, "TextField", "Phone")!.value, "3055550199");
  s = await call("act", { revision: s.revision, action: { type: "click", ref: find(s.tree, "Button", "Look up")!.ref } });
  s = await call("act", { revision: s.revision, action: { type: "click", ref: find(s.tree, "Button", "Get rates")!.ref } });
  const save = await call("act", { revision: s.revision, action: { type: "click", ref: find(s.tree, "Button", "Save quote")!.ref } });
  assert.match(save.refused ?? "", /Save quote/);
  assert.deepEqual(lines(), ["lookup:3055550199", "rates"]);
  step("did the task again and stopped before saving");
  children.pop()!.kill();

  // ——— a web page, in the browser that comes with Windows ———
  let rated = "";
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/rated") rated = url.searchParams.get("name") ?? "";
    res.setHeader("content-type", "text/html");
    const deep = 25;
    res.end(`<!doctype html><title>Carrier</title>${"<div>".repeat(deep)}<form onsubmit="return false"><label>Full name <input id="n"></label>
      <label>Code <input type="password"></label><button type="button" onclick="fetch('/rated?name='+encodeURIComponent(n.value))">Get rates</button>
      <button>Submit application</button></form>${"</div>".repeat(deep)}`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find((p) => existsSync(p));
  assert.ok(edge, "Edge is installed");
  children.push(spawn(edge, [`--user-data-dir=${join(root, "edge")}`, "--no-first-run", "--no-default-browser-check", `http://127.0.0.1:${port}/quote/8841?customer=maria`], { stdio: "ignore" }));
  await until("the page opens", async () => (await win.windows()).some((w) => w.title.startsWith("Carrier")));
  const page = await until("the page can be read", async () => {
    const p = await call("focus", { window: "Carrier" });
    return find(p.tree, "TextField", /Full name/) ? p : null;
  });
  const field = find(page.tree, "TextField", /Full name/)!;
  const at = await win.controlAt(field.bounds!.x + field.bounds!.width / 2, field.bounds!.y + field.bounds!.height / 2);
  assert.equal(at?.app, "Microsoft Edge");
  assert.match(at?.url ?? "", /\/quote\/8841/);
  assert.match(at?.label ?? "", /Full name/);
  assert.equal((await win.activeWindow())?.url?.includes("/quote/8841"), true);
  let p = await call("act", { revision: page.revision, action: { type: "type", ref: field.ref, text: "Ana Pérez" } });
  p = await call("act", { revision: p.revision, action: { type: "click", ref: find(p.tree, "Button", "Get rates")!.ref } });
  await until("the page got the name", async () => rated === "Ana Pérez", 5000);
  const submit = await call("act", { revision: p.revision, action: { type: "click", ref: find(p.tree, "Button", "Submit application")!.ref } });
  assert.match(submit.refused ?? "", /Submit application/);
  step("reads and fills a page in Edge, 25 levels deep, and won't submit it");
  server.close();

  // ——— the notification area icon ———
  const service = new WorkdayService({
    root: join(root, "service"), lessonsRoot: join(root, "lessons"), model: () => null,
    saveLesson: async () => ({ ok: true }), lessonRecording: () => false, emit: () => undefined,
  });
  service.shutdown();
  step("service starts and stops");
}

const deadline = setTimeout(() => finish(new Error("The test took too long.")), 240_000);

function finish(err?: unknown): void {
  clearTimeout(deadline);
  for (const c of children) if (c.pid) spawnSync("taskkill", ["/pid", String(c.pid), "/t", "/f"], { stdio: "ignore" });
  WinDesktop.shared().stop();
  if (err) console.error("FAILED", err);
  else console.log("windows test ok");
  app.exit(err ? 1 : 0);
}

app.on("window-all-closed", () => undefined);
void app.whenReady().then(main).then(() => finish(), finish);
