/**
 * Amor-native desktop control.
 * Accessibility tree first; screenshot when the tree is blind; CGEvent only as fallback.
 * All TCC stays on Amor.app.
 */

import { app, desktopCapturer, screen } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import koffi from "koffi";
import { WinDesktop } from "./winDesktop";
import {
  readComputerUsePrerequisites,
  type ComputerUsePrerequisites,
} from "./macPermissions";

const execFileAsync = promisify(execFile);

export const AMOR_DESKTOP_NAMESPACE = "amor_desktop";

export type DesktopBounds = { x: number; y: number; width: number; height: number };

export type DesktopNode = {
  ref: string;
  role: string;
  name: string;
  value?: string;
  bounds?: DesktopBounds;
  enabled: boolean;
  actions: string[];
  children?: DesktopNode[];
};

export type DesktopSnapshot = {
  revision: number;
  app: string | null;
  window: string | null;
  focused: string | null;
  tree: DesktopNode[];
  text: string;
};

export type DesktopWindowInfo = {
  id: string;
  app: string;
  title: string;
  focused: boolean;
};

export type DesktopAction =
  | { type: "click"; ref: string }
  | { type: "type"; ref?: string; text: string; submit?: boolean }
  | { type: "press"; keys: string }
  | { type: "scroll"; ref?: string; deltaY: number }
  | { type: "set_value"; ref: string; value: string }
  | { type: "click_xy"; x: number; y: number };

export type AxHandle = unknown;

type RefEntry = {
  element: AxHandle;
  role: string;
  name: string;
  bounds?: DesktopBounds;
  actions: string[];
  settable: boolean;
};

export type AxBridge = {
  createSystemWide: () => AxHandle;
  /** The control under a screen point (top-left origin, in points). Caller releases it. */
  elementAt: (x: number, y: number) => AxHandle | null;
  /** Give up on an app that doesn't answer, instead of freezing Amor with it. */
  setTimeoutSeconds: (element: AxHandle, seconds: number) => void;
  /** Chromium and Electron apps only describe their pages after being asked to. */
  exposeWebContent: (application: AxHandle, browser: boolean) => void;
  urlFrom: (value: unknown) => string | null;
  copyAttribute: (element: AxHandle, name: string) => unknown;
  copyActionNames: (element: AxHandle) => string[];
  setAttribute: (element: AxHandle, name: string, value: unknown) => boolean;
  performAction: (element: AxHandle, action: string) => boolean;
  getPid: (element: AxHandle) => number | null;
  createApplication: (pid: number) => AxHandle;
  release: (value: unknown) => void;
  stringFrom: (value: unknown) => string | null;
  boolFrom: (value: unknown) => boolean | null;
  arrayFrom: (value: unknown) => unknown[];
  pointFrom: (value: unknown) => { x: number; y: number } | null;
  sizeFrom: (value: unknown) => { width: number; height: number } | null;
  createCFString: (text: string) => unknown;
  retain: (value: unknown) => void;
  postClick: (x: number, y: number) => void;
  postScroll: (x: number, y: number, deltaY: number) => void;
  postKeyChord: (keys: string) => void;
  postText: (text: string) => void;
};

const MAX_NODES = 180;
const MAX_DEPTH = 8;
const SETTLE_MS = 350;
const SETTLE_CAP_MS = 800;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function amorBundleId(): string {
  return "com.amor.companion";
}

function isAmorAppName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return (
    n === "amor" ||
    n === "brokee" ||
    n === "voicee" ||
    n.includes("amor") ||
    n.includes("brokee")
  );
}

export function loadAxBridge(): AxBridge | null {
  if (process.platform !== "darwin") return null;
  try {
    const cf = koffi.load(
      "/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation",
    );
    const ax = koffi.load(
      "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
    );
    const cg = koffi.load(
      "/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics",
    );

    const CFIndex = "long";
    const CFStringCreateWithCString = cf.func(
      "CFStringCreateWithCString",
      "void*",
      ["void*", "str", "uint32"],
    ) as (alloc: null, str: string, encoding: number) => unknown;
    const CFRelease = cf.func("CFRelease", "void", ["void*"]) as (v: unknown) => void;
    const CFRetain = cf.func("CFRetain", "void*", ["void*"]) as (v: unknown) => unknown;
    const CFGetTypeID = cf.func("CFGetTypeID", "uint64", ["void*"]) as (
      v: unknown,
    ) => number | bigint;
    const CFStringGetTypeID = cf.func("CFStringGetTypeID", "uint64", []) as () =>
      | number
      | bigint;
    const CFBooleanGetTypeID = cf.func("CFBooleanGetTypeID", "uint64", []) as () =>
      | number
      | bigint;
    const CFArrayGetTypeID = cf.func("CFArrayGetTypeID", "uint64", []) as () =>
      | number
      | bigint;
    const CFArrayGetCount = cf.func("CFArrayGetCount", CFIndex, ["void*"]) as (
      a: unknown,
    ) => number | bigint;
    const CFArrayGetValueAtIndex = cf.func("CFArrayGetValueAtIndex", "void*", [
      "void*",
      CFIndex,
    ]) as (a: unknown, i: number) => unknown;
    const CFStringGetLength = cf.func("CFStringGetLength", CFIndex, ["void*"]) as (
      s: unknown,
    ) => number | bigint;
    const CFStringGetCString = cf.func("CFStringGetCString", "bool", [
      "void*",
      "void*",
      CFIndex,
      "uint32",
    ]) as (s: unknown, buf: Buffer, size: number, enc: number) => boolean;
    const CFBooleanGetValue = cf.func("CFBooleanGetValue", "bool", ["void*"]) as (
      b: unknown,
    ) => boolean;

    const VoidOut = koffi.pointer("void");
    const AXUIElementCreateSystemWide = ax.func("AXUIElementCreateSystemWide", "void*", []) as () => AxHandle;
    const AXUIElementCreateApplication = ax.func("AXUIElementCreateApplication", "void*", [
      "int",
    ]) as (pid: number) => AxHandle;
    const AXUIElementCopyAttributeValue = ax.func("AXUIElementCopyAttributeValue", "int", [
      "void*",
      "void*",
      koffi.out(VoidOut),
    ]) as (el: AxHandle, attr: unknown, out: unknown[]) => number;
    const AXUIElementSetAttributeValue = ax.func("AXUIElementSetAttributeValue", "int", [
      "void*",
      "void*",
      "void*",
    ]) as (el: AxHandle, attr: unknown, value: unknown) => number;
    const AXUIElementPerformAction = ax.func("AXUIElementPerformAction", "int", [
      "void*",
      "void*",
    ]) as (el: AxHandle, action: unknown) => number;
    const AXUIElementGetPid = ax.func("AXUIElementGetPid", "int", [
      "void*",
      koffi.out("int *"),
    ]) as (el: AxHandle, out: number[]) => number;
    const AXUIElementCopyActionNames = ax.func("AXUIElementCopyActionNames", "int", [
      "void*",
      koffi.out(VoidOut),
    ]) as (el: AxHandle, out: unknown[]) => number;
    const AXUIElementCopyElementAtPosition = ax.func("AXUIElementCopyElementAtPosition", "int", [
      "void*",
      "float",
      "float",
      koffi.out(VoidOut),
    ]) as (app: AxHandle, x: number, y: number, out: unknown[]) => number;
    const AXUIElementSetMessagingTimeout = ax.func("AXUIElementSetMessagingTimeout", "int", [
      "void*",
      "float",
    ]) as (el: AxHandle, seconds: number) => number;
    const CFURLGetTypeID = cf.func("CFURLGetTypeID", "uint64", []) as () => number | bigint;
    const CFURLGetString = cf.func("CFURLGetString", "void*", ["void*"]) as (u: unknown) => unknown;
    const AXValueGetValue = ax.func("AXValueGetValue", "bool", [
      "void*",
      "uint32",
      "void*",
    ]) as (v: unknown, type: number, ptr: Buffer) => boolean;
    const AXValueGetTypeID = ax.func("AXValueGetTypeID", "uint64", []) as () => number | bigint;

    const CGEventCreateMouseEvent = cg.func("CGEventCreateMouseEvent", "void*", [
      "void*",
      "uint32",
      "double",
      "double",
      "uint32",
    ]) as (
      src: null,
      type: number,
      x: number,
      y: number,
      button: number,
    ) => unknown;
    const CGEventCreateScrollWheelEvent = cg.func(
      "CGEventCreateScrollWheelEvent",
      "void*",
      ["void*", "uint32", "uint32", "int32"],
    ) as (src: null, units: number, wheelCount: number, wheel1: number) => unknown;
    const CGEventCreateKeyboardEvent = cg.func("CGEventCreateKeyboardEvent", "void*", [
      "void*",
      "uint16",
      "bool",
    ]) as (src: null, keyCode: number, keyDown: boolean) => unknown;
    const CGEventSetFlags = cg.func("CGEventSetFlags", "void", ["void*", "uint64"]) as (
      e: unknown,
      flags: number,
    ) => void;
    const CGEventPost = cg.func("CGEventPost", "void", ["uint32", "void*"]) as (
      tap: number,
      e: unknown,
    ) => void;
    const CGEventCreate = cg.func("CGEventCreate", "void*", ["void*"]) as (
      src: null,
    ) => unknown;
    const CGEventSetType = cg.func("CGEventSetType", "void", ["void*", "uint32"]) as (
      e: unknown,
      type: number,
    ) => void;
    const CGEventSetIntegerValueField = cg.func("CGEventSetIntegerValueField", "void", [
      "void*",
      "uint32",
      "int64",
    ]) as (e: unknown, field: number, value: number) => void;
    const CGWarpMouseCursorPosition = cg.func("CGWarpMouseCursorPosition", "int", [
      "double",
      "double",
    ]) as (x: number, y: number) => number;

    const kCFStringEncodingUTF8 = 0x08000100;
    const kAXErrorSuccess = 0;
    const kAXValueCGPointType = 1;
    const kAXValueCGSizeType = 2;
    const kCGHIDEventTap = 0;
    const kCGEventLeftMouseDown = 1;
    const kCGEventLeftMouseUp = 2;
    const kCGEventMouseMoved = 5;
    const kCGMouseButtonLeft = 0;
    const kCGScrollEventUnitLine = 1;
    const kCGEventFlagMaskShift = 1 << 17;
    const kCGEventFlagMaskControl = 1 << 18;
    const kCGEventFlagMaskAlternate = 1 << 19;
    const kCGEventFlagMaskCommand = 1 << 20;
    const kCGKeyboardEventKeycode = 9;

    const createCFString = (text: string): unknown =>
      CFStringCreateWithCString(null, text, kCFStringEncodingUTF8);

    const typeId = (value: unknown): bigint => BigInt(CFGetTypeID(value) as number | bigint);

    const stringFrom = (value: unknown): string | null => {
      if (value == null) return null;
      try {
        if (typeId(value) !== BigInt(CFStringGetTypeID() as number | bigint)) return null;
        const len = Number(CFStringGetLength(value));
        const buf = Buffer.alloc(Math.max(64, len * 4 + 1));
        if (!CFStringGetCString(value, buf, buf.length, kCFStringEncodingUTF8)) return null;
        const end = buf.indexOf(0);
        return buf.toString("utf8", 0, end < 0 ? buf.length : end);
      } catch {
        return null;
      }
    };

    const boolFrom = (value: unknown): boolean | null => {
      if (value == null) return null;
      try {
        if (typeId(value) !== BigInt(CFBooleanGetTypeID() as number | bigint)) return null;
        return CFBooleanGetValue(value);
      } catch {
        return null;
      }
    };

    const arrayFrom = (value: unknown): unknown[] => {
      if (value == null) return [];
      try {
        if (typeId(value) !== BigInt(CFArrayGetTypeID() as number | bigint)) return [];
        const count = Number(CFArrayGetCount(value));
        const out: unknown[] = [];
        for (let i = 0; i < count; i++) out.push(CFArrayGetValueAtIndex(value, i));
        return out;
      } catch {
        return [];
      }
    };

    const pointFrom = (value: unknown): { x: number; y: number } | null => {
      if (value == null) return null;
      try {
        if (typeId(value) !== BigInt(AXValueGetTypeID() as number | bigint)) return null;
        const buf = Buffer.alloc(16);
        if (!AXValueGetValue(value, kAXValueCGPointType, buf)) return null;
        return { x: buf.readDoubleLE(0), y: buf.readDoubleLE(8) };
      } catch {
        return null;
      }
    };

    const sizeFrom = (value: unknown): { width: number; height: number } | null => {
      if (value == null) return null;
      try {
        if (typeId(value) !== BigInt(AXValueGetTypeID() as number | bigint)) return null;
        const buf = Buffer.alloc(16);
        if (!AXValueGetValue(value, kAXValueCGSizeType, buf)) return null;
        return { width: buf.readDoubleLE(0), height: buf.readDoubleLE(8) };
      } catch {
        return null;
      }
    };

    const copyAttribute = (element: AxHandle, name: string): unknown => {
      const attr = createCFString(name);
      const out: unknown[] = [null];
      const err = AXUIElementCopyAttributeValue(element, attr, out);
      CFRelease(attr);
      if (err !== kAXErrorSuccess) return null;
      return out[0] ?? null;
    };

    const copyActionNames = (element: AxHandle): string[] => {
      const out: unknown[] = [null];
      const err = AXUIElementCopyActionNames(element, out);
      if (err !== kAXErrorSuccess || !out[0]) return [];
      const names = arrayFrom(out[0]).map((a) => stringFrom(a)).filter((a): a is string => !!a);
      CFRelease(out[0]);
      return names;
    };

    const setAttribute = (element: AxHandle, name: string, value: unknown): boolean => {
      const attr = createCFString(name);
      const err = AXUIElementSetAttributeValue(element, attr, value);
      CFRelease(attr);
      return err === kAXErrorSuccess;
    };

    const performAction = (element: AxHandle, action: string): boolean => {
      const name = createCFString(action);
      const err = AXUIElementPerformAction(element, name);
      CFRelease(name);
      return err === kAXErrorSuccess;
    };

    const getPid = (element: AxHandle): number | null => {
      const out: number[] = [0];
      const err = AXUIElementGetPid(element, out);
      if (err !== kAXErrorSuccess) return null;
      return out[0] ?? null;
    };

    const postMouse = (type: number, x: number, y: number) => {
      const event = CGEventCreateMouseEvent(null, type, x, y, kCGMouseButtonLeft);
      if (!event) return;
      CGEventPost(kCGHIDEventTap, event);
      CFRelease(event);
    };

    const postClick = (x: number, y: number) => {
      CGWarpMouseCursorPosition(x, y);
      postMouse(kCGEventMouseMoved, x, y);
      postMouse(kCGEventLeftMouseDown, x, y);
      postMouse(kCGEventLeftMouseUp, x, y);
    };

    const postScroll = (x: number, y: number, deltaY: number) => {
      CGWarpMouseCursorPosition(x, y);
      const lines = Math.max(-20, Math.min(20, Math.round(deltaY / 40)));
      const event = CGEventCreateScrollWheelEvent(
        null,
        kCGScrollEventUnitLine,
        1,
        -lines,
      );
      if (!event) return;
      CGEventPost(kCGHIDEventTap, event);
      CFRelease(event);
    };

    const KEYCODES: Record<string, number> = {
      a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9,
      b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17, "1": 18, "2": 19, "3": 20,
      "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29,
      "]": 30, o: 31, u: 32, "[": 33, i: 34, p: 35, return: 36, enter: 36, l: 37,
      j: 38, "'": 39, k: 40, ";": 41, "\\": 42, ",": 43, "/": 44, n: 45, m: 46,
      ".": 47, tab: 48, space: 49, "`": 50, delete: 51, backspace: 51, escape: 53,
      esc: 53, left: 123, right: 124, down: 125, up: 126,
    };

    const postKey = (keyCode: number, down: boolean, flags: number) => {
      const event = CGEventCreateKeyboardEvent(null, keyCode, down);
      if (!event) return;
      if (flags) CGEventSetFlags(event, flags);
      CGEventPost(kCGHIDEventTap, event);
      CFRelease(event);
    };

    const flagsFor = (token: string): number => {
      const t = token.toLowerCase();
      if (t === "cmd" || t === "command" || t === "meta") return kCGEventFlagMaskCommand;
      if (t === "shift") return kCGEventFlagMaskShift;
      if (t === "alt" || t === "option") return kCGEventFlagMaskAlternate;
      if (t === "ctrl" || t === "control") return kCGEventFlagMaskControl;
      return 0;
    };

    const postKeyChord = (keys: string) => {
      const parts = keys
        .split("+")
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length === 0) return;
      let flags = 0;
      let key = parts[parts.length - 1]!.toLowerCase();
      for (let i = 0; i < parts.length - 1; i++) flags |= flagsFor(parts[i]!);
      if (flagsFor(key)) {
        // Chord of only modifiers — ignore.
        return;
      }
      const code = KEYCODES[key];
      if (code == null) return;
      postKey(code, true, flags);
      postKey(code, false, flags);
    };

    const postText = (text: string) => {
      for (const ch of text) {
        if (ch === "\n") {
          postKeyChord("return");
          continue;
        }
        const lower = ch.toLowerCase();
        const code = KEYCODES[lower];
        if (code == null) continue;
        const flags = ch !== lower ? kCGEventFlagMaskShift : 0;
        postKey(code, true, flags);
        postKey(code, false, flags);
      }
    };

    void CGEventCreate;
    void CGEventSetType;
    void CGEventSetIntegerValueField;
    void kCGKeyboardEventKeycode;

    return {
      createSystemWide: () => AXUIElementCreateSystemWide(),
      elementAt: (x, y) => {
        const system = AXUIElementCreateSystemWide();
        const out: unknown[] = [null];
        const err = AXUIElementCopyElementAtPosition(system, x, y, out);
        CFRelease(system);
        return err === kAXErrorSuccess ? (out[0] ?? null) : null;
      },
      setTimeoutSeconds: (element, seconds) => {
        AXUIElementSetMessagingTimeout(element, seconds);
      },
      exposeWebContent: (application, browser) => {
        const yes = koffi.decode(cf.symbol("kCFBooleanTrue"), "void*") as unknown;
        setAttribute(application, "AXManualAccessibility", yes);
        if (browser) setAttribute(application, "AXEnhancedUserInterface", yes);
      },
      urlFrom: (value) => {
        if (value == null) return null;
        try {
          if (typeId(value) !== BigInt(CFURLGetTypeID() as number | bigint)) return stringFrom(value);
          return stringFrom(CFURLGetString(value));
        } catch {
          return null;
        }
      },
      copyAttribute,
      copyActionNames,
      setAttribute,
      performAction,
      getPid,
      createApplication: (pid: number) => AXUIElementCreateApplication(pid),
      release: (value: unknown) => {
        if (value != null) {
          try {
            CFRelease(value);
          } catch {
            /* ignore */
          }
        }
      },
      stringFrom,
      boolFrom,
      arrayFrom,
      pointFrom,
      sizeFrom,
      createCFString,
      retain: (value: unknown) => {
        if (value != null) {
          try {
            CFRetain(value);
          } catch {
            /* ignore */
          }
        }
      },
      postClick,
      postScroll,
      postKeyChord,
      postText,
    };
  } catch (err) {
    console.warn("[desktop] failed to load AX bridge", err);
    return null;
  }
}

function centerOf(bounds?: DesktopBounds): { x: number; y: number } | null {
  if (!bounds) return null;
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
}

function renderTreeText(nodes: DesktopNode[], indent = 0): string {
  const lines: string[] = [];
  for (const node of nodes) {
    const pad = "  ".repeat(indent);
    const value =
      node.value !== undefined && node.value !== "" ? ` value=${JSON.stringify(node.value)}` : "";
    const enabled = node.enabled ? "" : " disabled";
    lines.push(
      `${pad}- [${node.ref}] ${node.role} ${JSON.stringify(node.name)}${value}${enabled}`,
    );
    if (node.children?.length) lines.push(renderTreeText(node.children, indent + 1));
  }
  return lines.join("\n");
}

function snapshotText(revision: number, s: Pick<DesktopSnapshot, "app" | "window" | "focused" | "tree">): string {
  return [
    `revision=${revision}`,
    `app=${s.app || "(none)"}`,
    `window=${s.window || "(none)"}`,
    `focused=${s.focused || "(none)"}`,
    renderTreeText(s.tree) || "(empty tree)",
  ].join("\n");
}

export const AMOR_DESKTOP_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "amor_desktop__list_windows",
      description: "List on-screen windows for apps other than Amor.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "amor_desktop__focus",
      description: "Focus an app by name (or partial window title), then return a snapshot.",
      parameters: {
        type: "object",
        properties: {
          app: { type: "string", description: "Application name, e.g. Google Chrome" },
          window: { type: "string", description: "Optional window title substring" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "amor_desktop__snapshot",
      description:
        "Read the accessibility tree of the focused window. Prefer this before acting.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "amor_desktop__act",
      description:
        "Perform one desktop action using refs from the latest snapshot revision. Stale revisions fail.",
      parameters: {
        type: "object",
        properties: {
          revision: { type: "integer" },
          action: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: ["click", "type", "press", "scroll", "set_value", "click_xy"],
              },
              ref: { type: "string" },
              text: { type: "string" },
              value: { type: "string" },
              keys: { type: "string" },
              submit: { type: "boolean" },
              deltaY: { type: "number" },
              x: { type: "number" },
              y: { type: "number" },
            },
            required: ["type"],
            additionalProperties: false,
          },
        },
        required: ["revision", "action"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "amor_desktop__screenshot",
      description:
        "Capture the focused display region as an image. Use when the accessibility tree cannot name the control.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
] as const;

export class DesktopHost {
  readonly #bridge: AxBridge | null;
  readonly #win: WinDesktop | null;
  readonly #prerequisites: () => ComputerUsePrerequisites;
  #revision = 0;
  #refs = new Map<string, RefEntry>();
  #queue: Promise<unknown> = Promise.resolve();
  #ownPid: number;

  constructor(prerequisites: () => ComputerUsePrerequisites = readComputerUsePrerequisites) {
    this.#bridge = loadAxBridge();
    this.#win = process.platform === "win32" ? WinDesktop.shared() : null;
    this.#prerequisites = prerequisites;
    this.#ownPid = process.pid;
  }

  #enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  #assertReady(): void {
    if (this.#win) return;
    if (process.platform !== "darwin") {
      throw new Error("Desktop control is only available on Mac and Windows.");
    }
    const prep = this.#prerequisites();
    if (!prep.screenRecording || !prep.accessibility) {
      throw new Error(
        "Grant Screen Recording and Accessibility to Amor.app in System Settings, then Recheck.",
      );
    }
    if (!this.#bridge) {
      throw new Error("macOS Accessibility bridge failed to load.");
    }
  }

  async listWindows(): Promise<{ windows: DesktopWindowInfo[]; frontmost: string | null }> {
    return this.#enqueue(async () => {
      this.#assertReady();
      if (this.#win) {
        const windows = (await this.#win.windows()).filter((w) => !isAmorAppName(w.app));
        return { windows, frontmost: windows.find((w) => w.focused)?.app ?? null };
      }
      const sources = await desktopCapturer.getSources({
        types: ["window"],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: false,
      });
      const focusedApp = this.#focusedAppName();
      const windows: DesktopWindowInfo[] = [];
      for (const source of sources) {
        const name = source.name || "";
        const appName = name.includes(" — ")
          ? name.slice(0, name.indexOf(" — ")).trim()
          : name.includes(" - ")
            ? name.slice(0, name.indexOf(" - ")).trim()
            : name.trim();
        if (isAmorAppName(appName) || isAmorAppName(name)) continue;
        const title =
          name.includes(" — ")
            ? name.slice(name.indexOf(" — ") + 3).trim()
            : name.includes(" - ")
              ? name.slice(name.indexOf(" - ") + 3).trim()
              : name;
        windows.push({
          id: source.id,
          app: appName || name,
          title,
          focused: !!focusedApp && appName.toLowerCase() === focusedApp.toLowerCase(),
        });
      }
      return { windows, frontmost: focusedApp };
    });
  }

  async focus(input: { app?: string; window?: string }): Promise<DesktopSnapshot> {
    return this.#enqueue(async () => {
      this.#assertReady();
      const appName = (input.app || "").trim();
      const windowTitle = (input.window || "").trim();
      if (!appName && !windowTitle) {
        throw new Error("focus requires app or window.");
      }
      if (this.#win) {
        await this.#win.focus({ app: appName, window: windowTitle });
        await delay(SETTLE_MS);
        return this.#takeSnapshot();
      }
      const target = appName || windowTitle;
      try {
        await execFileAsync("/usr/bin/open", ["-a", target], { timeout: 8_000 });
      } catch (err) {
        // Fallback: try matching a capturer window name.
        const listed = await desktopCapturer.getSources({
          types: ["window"],
          thumbnailSize: { width: 0, height: 0 },
        });
        const match = listed.find((s) => {
          const n = (s.name || "").toLowerCase();
          return (
            (appName && n.includes(appName.toLowerCase())) ||
            (windowTitle && n.includes(windowTitle.toLowerCase()))
          );
        });
        if (!match) {
          throw new Error(
            `Could not focus “${target}”: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
        const inferred = match.name.split(/ — | - /)[0]?.trim() || match.name;
        await execFileAsync("/usr/bin/open", ["-a", inferred], { timeout: 8_000 });
      }
      await delay(SETTLE_MS);
      return this.#takeSnapshot();
    });
  }

  async snapshot(): Promise<DesktopSnapshot> {
    return this.#enqueue(async () => {
      this.#assertReady();
      return this.#takeSnapshot();
    });
  }

  async act(revision: number, action: DesktopAction): Promise<DesktopSnapshot> {
    return this.#enqueue(async () => {
      this.#assertReady();
      if (revision !== this.#revision) {
        throw new Error("Stale desktop references. Take a fresh snapshot before acting.");
      }
      if (this.#win) {
        await this.#win.act(action);
        await delay(Math.min(SETTLE_CAP_MS, SETTLE_MS + 150));
        return this.#takeSnapshot();
      }
      const bridge = this.#bridge!;
      switch (action.type) {
        case "click": {
          const entry = this.#requireRef(action.ref);
          if (!bridge.performAction(entry.element, "AXPress")) {
            const point = centerOf(entry.bounds);
            if (!point) throw new Error(`Element ${action.ref} has no press action or bounds.`);
            bridge.postClick(point.x, point.y);
          }
          break;
        }
        case "click_xy": {
          bridge.postClick(action.x, action.y);
          break;
        }
        case "set_value": {
          const entry = this.#requireRef(action.ref);
          const cf = bridge.createCFString(action.value);
          const ok = bridge.setAttribute(entry.element, "AXValue", cf);
          bridge.release(cf);
          if (!ok) throw new Error(`Could not set value on ${action.ref}.`);
          break;
        }
        case "type": {
          if (action.ref) {
            const entry = this.#requireRef(action.ref);
            if (entry.settable) {
              const cf = bridge.createCFString(action.text);
              bridge.setAttribute(entry.element, "AXValue", cf);
              bridge.release(cf);
            } else {
              bridge.performAction(entry.element, "AXPress");
              await delay(80);
              bridge.postText(action.text);
            }
          } else {
            bridge.postText(action.text);
          }
          if (action.submit) bridge.postKeyChord("return");
          break;
        }
        case "press": {
          bridge.postKeyChord(action.keys);
          break;
        }
        case "scroll": {
          let point = { x: 0, y: 0 };
          if (action.ref) {
            const entry = this.#requireRef(action.ref);
            point = centerOf(entry.bounds) || point;
          } else {
            const display = screen.getPrimaryDisplay();
            point = {
              x: display.bounds.x + display.bounds.width / 2,
              y: display.bounds.y + display.bounds.height / 2,
            };
          }
          bridge.postScroll(point.x, point.y, action.deltaY);
          break;
        }
        default: {
          const _exhaustive: never = action;
          throw new Error(`Unknown desktop action: ${JSON.stringify(_exhaustive)}`);
        }
      }
      await delay(Math.min(SETTLE_CAP_MS, SETTLE_MS + 150));
      return this.#takeSnapshot();
    });
  }

  async screenshot(): Promise<{ dataUrl: string; width: number; height: number }> {
    return this.#enqueue(async () => {
      this.#assertReady();
      const display = screen.getPrimaryDisplay();
      const maxSide = 1280;
      const scale = Math.min(
        1,
        maxSide / Math.max(display.size.width, display.size.height),
      );
      const width = Math.max(1, Math.round(display.size.width * scale));
      const height = Math.max(1, Math.round(display.size.height * scale));
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width, height },
        fetchWindowIcons: false,
      });
      const source =
        sources.find((s) => s.display_id === String(display.id)) || sources[0];
      if (!source || source.thumbnail.isEmpty()) {
        throw new Error("Screenshot failed — confirm Screen Recording for Amor.app.");
      }
      const size = source.thumbnail.getSize();
      return {
        dataUrl: source.thumbnail.toDataURL(),
        width: size.width,
        height: size.height,
      };
    });
  }

  async handleTool(
    tool: string,
    args: Record<string, unknown>,
  ): Promise<{ text?: string; imageUrl?: string }> {
    const name = tool.includes("__")
      ? tool.split("__").slice(1).join("__")
      : tool.replace(/^amor_desktop[._]/, "");
    switch (name) {
      case "list_windows": {
        const result = await this.listWindows();
        return { text: JSON.stringify(result) };
      }
      case "focus": {
        const snapshot = await this.focus({
          app: typeof args.app === "string" ? args.app : undefined,
          window: typeof args.window === "string" ? args.window : undefined,
        });
        return { text: JSON.stringify(snapshot) };
      }
      case "snapshot": {
        const snapshot = await this.snapshot();
        return { text: JSON.stringify(snapshot) };
      }
      case "act": {
        const revision = Number(args.revision);
        if (!Number.isFinite(revision)) throw new Error("act requires revision.");
        const action = parseDesktopAction(args.action);
        const snapshot = await this.act(revision, action);
        return { text: JSON.stringify(snapshot) };
      }
      case "screenshot": {
        const shot = await this.screenshot();
        return {
          text: JSON.stringify({
            width: shot.width,
            height: shot.height,
            note: `Screenshot is ${shot.width}x${shot.height} pixels (downscaled, aspect preserved).`,
          }),
          imageUrl: shot.dataUrl,
        };
      }
      default:
        throw new Error(`Unknown desktop tool: ${tool}`);
    }
  }

  #requireRef(ref: string): RefEntry {
    const entry = this.#refs.get(ref);
    if (!entry) throw new Error(`Unknown element ref “${ref}”. Take a fresh snapshot.`);
    return entry;
  }

  #focusedAppName(): string | null {
    const bridge = this.#bridge;
    if (!bridge) return null;
    const system = bridge.createSystemWide();
    const focused = bridge.copyAttribute(system, "AXFocusedApplication");
    bridge.release(system);
    if (!focused) return null;
    const title =
      bridge.stringFrom(bridge.copyAttribute(focused, "AXTitle")) ||
      bridge.stringFrom(bridge.copyAttribute(focused, "AXDescription"));
    return title;
  }

  #clearRefs(): void {
    const bridge = this.#bridge;
    if (bridge) {
      for (const entry of this.#refs.values()) {
        bridge.release(entry.element);
      }
    }
    this.#refs.clear();
  }

  async #takeSnapshot(): Promise<DesktopSnapshot> {
    if (this.#win) {
      this.#revision += 1;
      const s = await this.#win.snapshot();
      // Never drive Amor's own UI from the lesson loop.
      if (s.app && isAmorAppName(s.app)) s.tree = [];
      return { revision: this.#revision, ...s, text: snapshotText(this.#revision, s) };
    }
    const bridge = this.#bridge!;
    this.#clearRefs();
    this.#revision += 1;
    const revision = this.#revision;

    const system = bridge.createSystemWide();
    const focusedApp = bridge.copyAttribute(system, "AXFocusedApplication");
    bridge.release(system);

    let appName: string | null = null;
    let windowTitle: string | null = null;
    let focusedName: string | null = null;
    const tree: DesktopNode[] = [];
    let nodeCount = 0;

    if (focusedApp) {
      const pid = bridge.getPid(focusedApp);
      if (pid != null && pid === this.#ownPid) {
        // Never drive Amor's own UI from the lesson loop.
        appName = app.getName() || "Amor";
      } else {
        appName =
          bridge.stringFrom(bridge.copyAttribute(focusedApp, "AXTitle")) ||
          bridge.stringFrom(bridge.copyAttribute(focusedApp, "AXDescription"));
        if (appName && isAmorAppName(appName)) {
          // Skip own app even if pid check failed.
        } else {
          const windows = bridge.arrayFrom(bridge.copyAttribute(focusedApp, "AXWindows"));
          const focusedWindow =
            bridge.copyAttribute(focusedApp, "AXFocusedWindow") || windows[0] || null;
          if (focusedWindow) {
            windowTitle =
              bridge.stringFrom(bridge.copyAttribute(focusedWindow, "AXTitle")) || null;
            const focusedEl = bridge.copyAttribute(focusedWindow, "AXFocusedUIElement");
            if (focusedEl) {
              focusedName =
                bridge.stringFrom(bridge.copyAttribute(focusedEl, "AXTitle")) ||
                bridge.stringFrom(bridge.copyAttribute(focusedEl, "AXDescription")) ||
                bridge.stringFrom(bridge.copyAttribute(focusedEl, "AXRole"));
            }
            const walk = (element: AxHandle, depth: number): DesktopNode | null => {
              if (nodeCount >= MAX_NODES || depth > MAX_DEPTH) return null;
              const role =
                bridge.stringFrom(bridge.copyAttribute(element, "AXRole")) || "unknown";
              if (role === "AXApplication") return null;
              const title =
                bridge.stringFrom(bridge.copyAttribute(element, "AXTitle")) ||
                bridge.stringFrom(bridge.copyAttribute(element, "AXDescription")) ||
                bridge.stringFrom(bridge.copyAttribute(element, "AXIdentifier")) ||
                "";
              const subrole = bridge.stringFrom(bridge.copyAttribute(element, "AXSubrole"));
              const rawValue = bridge.copyAttribute(element, "AXValue");
              let value = bridge.stringFrom(rawValue) ?? undefined;
              const secure =
                subrole === "AXSecureTextField" ||
                role === "AXTextField" && /password/i.test(title);
              if (secure && value) value = "•••";
              const enabled = bridge.boolFrom(bridge.copyAttribute(element, "AXEnabled"));
              const pos = bridge.pointFrom(bridge.copyAttribute(element, "AXPosition"));
              const size = bridge.sizeFrom(bridge.copyAttribute(element, "AXSize"));
              const bounds =
                pos && size
                  ? {
                      x: pos.x,
                      y: pos.y,
                      width: size.width,
                      height: size.height,
                    }
                  : undefined;
              const actionNames = bridge.copyActionNames(element);
              const actions = new Set(actionNames);
              if (/Button|CheckBox|RadioButton|Link|MenuItem|Disclosure|PopUp/i.test(role)) {
                actions.add("AXPress");
              }
              const canSet =
                role === "AXTextField" ||
                role === "AXTextArea" ||
                role === "AXComboBox" ||
                role === "AXSearchField";

              nodeCount += 1;
              const ref = `e${nodeCount}`;
              // Retain so act() can use the element after the walk returns.
              bridge.retain(element);
              this.#refs.set(ref, {
                element,
                role,
                name: title,
                bounds,
                actions: [...actions],
                settable: canSet,
              });

              const childrenRaw = bridge.arrayFrom(bridge.copyAttribute(element, "AXChildren"));
              const children: DesktopNode[] = [];
              for (const child of childrenRaw) {
                if (nodeCount >= MAX_NODES) break;
                const node = walk(child as AxHandle, depth + 1);
                if (node) children.push(node);
              }

              // Skip empty anonymous groups that only wrap one child — keep tree compact.
              if (
                !title &&
                (role === "AXGroup" || role === "AXScrollArea") &&
                children.length === 1 &&
                !value
              ) {
                return children[0]!;
              }

              return {
                ref,
                role: role.replace(/^AX/, ""),
                name: title,
                value,
                bounds,
                enabled: enabled !== false,
                actions: [...actions],
                children: children.length ? children : undefined,
              };
            };
            const root = walk(focusedWindow as AxHandle, 0);
            if (root) tree.push(root);
          }
        }
      }
    }

    void amorBundleId;
    const text = snapshotText(revision, { app: appName, window: windowTitle, focused: focusedName, tree });

    return {
      revision,
      app: appName,
      window: windowTitle,
      focused: focusedName,
      tree,
      text,
    };
  }
}

export function parseDesktopAction(raw: unknown): DesktopAction {
  if (!isRecord(raw) || typeof raw.type !== "string") {
    throw new Error("Invalid desktop action.");
  }
  switch (raw.type) {
    case "click":
      if (typeof raw.ref !== "string") throw new Error("click requires ref.");
      return { type: "click", ref: raw.ref };
    case "click_xy":
      return { type: "click_xy", x: Number(raw.x), y: Number(raw.y) };
    case "type":
      if (typeof raw.text !== "string") throw new Error("type requires text.");
      return {
        type: "type",
        ref: typeof raw.ref === "string" ? raw.ref : undefined,
        text: raw.text,
        submit: !!raw.submit,
      };
    case "press":
      if (typeof raw.keys !== "string") throw new Error("press requires keys.");
      return { type: "press", keys: raw.keys };
    case "scroll":
      return {
        type: "scroll",
        ref: typeof raw.ref === "string" ? raw.ref : undefined,
        deltaY: Number(raw.deltaY) || 0,
      };
    case "set_value":
      if (typeof raw.ref !== "string" || typeof raw.value !== "string") {
        throw new Error("set_value requires ref and value.");
      }
      return { type: "set_value", ref: raw.ref, value: raw.value };
    default:
      throw new Error(`Unknown action type: ${raw.type}`);
  }
}
