/// <reference path="./text-modules.d.ts" />
/**
 * Windows side of desktop reading and control. Talks to winUia.cs, which runs
 * in the Windows PowerShell that comes with the system, so there is nothing to
 * install and no native module to build.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import helperSource from "./winUia.cs";
import type { DesktopAction, DesktopNode, DesktopWindowInfo } from "./desktopControl";

export type WinControl = {
  app: string;
  window: string | null;
  url: string | null;
  role: string | null;
  label: string | null;
  secure: boolean;
};

export type WinWindow = {
  app: string;
  window: string;
  url: string | null;
  /** Real pixels, not scaled ones. */
  bounds: { x: number; y: number; width: number; height: number };
};

const START_MS = 30_000;
const REQUEST_MS = 12_000;

const START = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:AMOR_UIA_SOURCE,[Text.Encoding]::UTF8)) -ReferencedAssemblies UIAutomationClient,UIAutomationTypes,WindowsBase,System.Web.Extensions",
  "[AmorUia]::Run([int]$env:AMOR_UIA_PID)",
].join(";");

export class WinDesktop {
  static #shared: WinDesktop | null = null;

  /** One helper for the whole app. */
  static shared(): WinDesktop {
    return (this.#shared ??= new WinDesktop());
  }

  #child: ChildProcessWithoutNullStreams | null = null;
  #ready: Promise<void> | null = null;
  #waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  #seq = 0;

  /** Starting takes a second or two, so do it before the first click needs it. */
  start(): Promise<void> {
    return (this.#ready ??= this.#launch());
  }

  stop(): void {
    this.#child?.kill();
    this.#lost(new Error("The Windows helper was stopped."));
  }

  controlAt(x: number, y: number): Promise<WinControl | null> {
    return this.#ask("at", { x, y });
  }

  focusedControl(): Promise<WinControl | null> {
    return this.#ask("focused");
  }

  activeWindow(): Promise<WinWindow | null> {
    return this.#ask("window");
  }

  windows(): Promise<DesktopWindowInfo[]> {
    return this.#ask("windows");
  }

  async focus(input: { app?: string; window?: string }): Promise<void> {
    await this.#ask("focus", input);
  }

  snapshot(): Promise<{ app: string | null; window: string | null; focused: string | null; tree: DesktopNode[] }> {
    return this.#ask("snapshot");
  }

  async act(action: DesktopAction): Promise<void> {
    switch (action.type) {
      case "click":
        await this.#ask("press", { ref: action.ref });
        return;
      case "click_xy":
        await this.#ask("click", { x: action.x, y: action.y });
        return;
      case "set_value":
        await this.#ask("set", { ref: action.ref, text: action.value });
        return;
      case "type":
        if (action.ref) await this.#ask("set", { ref: action.ref, text: action.text });
        else await this.#ask("text", { text: action.text });
        if (action.submit) await this.#ask("keys", { keys: "enter" });
        return;
      case "press":
        await this.#ask("keys", { keys: action.keys });
        return;
      case "scroll": {
        if (action.ref) {
          await this.#ask("scrollRef", { ref: action.ref, delta: action.deltaY });
          return;
        }
        const w = await this.activeWindow();
        if (!w) throw new Error("There is no window to scroll.");
        await this.#ask("scroll", { x: w.bounds.x + w.bounds.width / 2, y: w.bounds.y + w.bounds.height / 2, delta: action.deltaY });
        return;
      }
      default: {
        const _exhaustive: never = action;
        throw new Error(`Unknown desktop action: ${JSON.stringify(_exhaustive)}`);
      }
    }
  }

  #launch(): Promise<void> {
    return new Promise((resolve, reject) => {
      const dir = mkdtempSync(join(tmpdir(), "amor-uia-"));
      const source = join(dir, "winUia.cs");
      writeFileSync(source, helperSource);
      const shell = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const child = spawn(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", START], {
        windowsHide: true,
        env: { ...process.env, AMOR_UIA_SOURCE: source, AMOR_UIA_PID: String(process.pid) },
      });
      this.#child = child;
      let errors = "";
      const timer = setTimeout(() => fail("it took too long to start"), START_MS);
      const cleanup = () => {
        clearTimeout(timer);
        rmSync(dir, { recursive: true, force: true });
      };
      const fail = (why: string) => {
        cleanup();
        if (this.#child === child) {
          child.kill();
          const err = new Error(`Amor couldn't start reading the screen on Windows: ${why}`);
          this.#lost(err);
          reject(err);
        }
      };
      child.stderr.on("data", (b) => (errors = (errors + String(b)).slice(-2000)));
      child.on("error", (e) => fail(e.message));
      child.on("exit", () => fail(errors.trim().split("\n").slice(0, 3).join(" ") || "the helper closed"));
      child.stdin.on("error", () => undefined);
      createInterface({ input: child.stdout }).on("line", (line) => {
        let msg: { ready?: boolean; id?: number; result?: unknown; error?: string };
        try {
          msg = JSON.parse(line) as typeof msg;
        } catch {
          return;
        }
        if (msg.ready) {
          cleanup();
          resolve();
          return;
        }
        const w = this.#waiting.get(Number(msg.id));
        if (!w) return;
        this.#waiting.delete(Number(msg.id));
        clearTimeout(w.timer);
        if (msg.error) w.reject(new Error(msg.error));
        else w.resolve(msg.result ?? null);
      });
    });
  }

  /** The next request starts a new helper. */
  #lost(err: Error): void {
    this.#child = null;
    this.#ready = null;
    for (const w of this.#waiting.values()) {
      clearTimeout(w.timer);
      w.reject(err);
    }
    this.#waiting.clear();
  }

  async #ask<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    await this.start();
    const id = ++this.#seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        // An app that doesn't answer blocks every later request too.
        this.#child?.kill();
        this.#lost(new Error("An app on screen stopped answering."));
      }, REQUEST_MS);
      this.#waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.#child!.stdin.write(`${JSON.stringify({ id, op, ...args })}\n`);
    });
  }
}
