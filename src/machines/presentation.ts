export type PresentationState =
  | "idle"
  | "listening"
  | "call"
  | "browser_overlay"
  | "post_call";

export type AgentUIState = "idle" | "thinking" | "tool_calling" | "speaking" | "error";
export type BrowserUIState = "idle" | "navigating" | "reading" | "completed" | "error";
export type TranscriptionUIState = "off" | "streaming" | "finalizing" | "error";

export type TabId = "conversation" | "insights" | "quotes";

export function nextPresentation(args: {
  current: PresentationState;
  callActive: boolean;
  callTerminal: boolean;
  listening: boolean;
  /** True when agent browser has tabs AND the user opted to show them. */
  browserVisible: boolean;
  dismissPostCall: boolean;
}): PresentationState {
  const { current, callActive, callTerminal, listening, browserVisible, dismissPostCall } =
    args;

  if (dismissPostCall && current === "post_call") {
    return listening ? "listening" : "idle";
  }

  if (callActive) {
    // Stay on "call" even when Navigator is revealed. Flipping to
    // browser_overlay re-ran chrome/resize/overlay bind and blinked the view.
    return "call";
  }

  // Keep call presentation after hangup so the populated CRM/call UI stays put.
  if (callTerminal && (current === "call" || current === "browser_overlay")) {
    return "call";
  }
  if (callTerminal && current === "post_call") {
    return "post_call";
  }

  // Only expand into browser_overlay when the user reveals the live view.
  if (browserVisible) return "browser_overlay";

  if (listening) return "listening";
  if (current === "post_call") return "post_call";
  // Leaving a revealed browser returns to idle (tabs may still run hidden).
  if (current === "browser_overlay") return "idle";
  return "idle";
}

/** Floating buddy — large enough that the still heart fills the click plate. */
export const FLOAT_WINDOW = { width: 220, height: 220 } as const;

/** Interactive companion sizes — large enough for text + voice controls. */
export function windowSizeFor(
  state: PresentationState,
  opts: { panelOpen?: boolean; callActive?: boolean; navigatorSide?: boolean } = {},
): { width: number; height: number } {
  const base = shellSizeFor(state, opts);
  // Navigator beside the call (prototype layout): same height, wider window.
  if (opts.navigatorSide && (opts.panelOpen ?? true)) return { width: base.width + NAVIGATOR_SIDE_WIDTH, height: base.height };
  return base;
}

/** Extra width for the Navigator column beside the call. */
export const NAVIGATOR_SIDE_WIDTH = 760;

function shellSizeFor(
  state: PresentationState,
  opts: { panelOpen?: boolean; callActive?: boolean },
): { width: number; height: number } {
  const panelOpen = opts.panelOpen ?? true;
  const callActive = opts.callActive ?? false;

  // Face / float buddy — compact window whenever the panel is closed.
  if (!panelOpen) {
    return { width: FLOAT_WINDOW.width, height: FLOAT_WINDOW.height };
  }

  /** Amor panel shell — ~155% of the original compact workspace. */
  const SHELL = { width: 650, height: 960 } as const;
  const CALL_SHELL = { width: 650, height: 1115 } as const;

  switch (state) {
    case "idle":
      return SHELL;
    case "listening":
      return SHELL;
    case "call":
      return CALL_SHELL;
    case "browser_overlay":
      // Keep call height while a call is up so focusing Navigator does not
      // resize the window (resize + overlay rebind reads as a blink).
      // Off-call, match idle shell for the same reason.
      return callActive ? CALL_SHELL : SHELL;
    case "post_call":
      return { width: 650, height: 1055 };
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}
