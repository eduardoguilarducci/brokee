/**
 * Lesson Run loop: call the configured chat API with tools; execute locally.
 * Does not start Codex/Claude CLIs or Codex Computer Use.app.
 */

import type { BrowserHost } from "openbot-apache/runtime";
import {
  AMOR_DESKTOP_TOOLS,
  DesktopHost,
} from "./desktopControl";
import type { EffectiveLlmConfig } from "../src/lessons/modelSettings";
import type { RunGuard } from "../src/watch/guard";

export type LessonRunProgress = {
  lessonId: string;
  phase: "running" | "completed" | "failed" | "cancelled";
  message: string;
  step?: number;
  model?: string;
};

export type LessonRunResult = {
  ok: boolean;
  cancelled: boolean;
  message: string;
  steps: number;
};

type OpenAiToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type OpenAiMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | Array<{ type: string; text?: string; image_url?: { url: string } }> | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
  name?: string;
};

const MAX_STEPS = 48;

const BROWSER_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "openbot_browser__open",
      description: "Open an HTTP(S) URL in Amor's private browser.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "openbot_browser__list_tabs",
      description: "List browser tabs.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "openbot_browser__snapshot",
      description: "Read the page accessibility-like snapshot and element refs.",
      parameters: {
        type: "object",
        properties: { tabId: { type: "string" } },
        required: ["tabId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "openbot_browser__act",
      description: "Act on a browser element using a fresh snapshot revision.",
      parameters: {
        type: "object",
        properties: {
          tabId: { type: "string" },
          revision: { type: "integer" },
          action: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: ["click", "type", "key", "scroll", "back", "forward", "reload"],
              },
              ref: { type: "string" },
              text: { type: "string" },
              submit: { type: "boolean" },
              key: { type: "string" },
              deltaY: { type: "number" },
            },
            required: ["type"],
            additionalProperties: false,
          },
        },
        required: ["tabId", "revision", "action"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "openbot_browser__screenshot",
      description: "Capture the visible browser page.",
      parameters: {
        type: "object",
        properties: { tabId: { type: "string" } },
        required: ["tabId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "openbot_browser__close_tab",
      description: "Close a browser tab.",
      parameters: {
        type: "object",
        properties: { tabId: { type: "string" } },
        required: ["tabId"],
        additionalProperties: false,
      },
    },
  },
];

function systemPrompt(): string {
  return [
    `You are Amor replaying a taught desktop lesson on ${process.platform === "win32" ? "Windows" : "a Mac"}.`,
    "Use openbot_browser_* tools for pages inside Amor's Navigator browser.",
    "Use amor_desktop_* tools for every other app.",
    "Always snapshot (or list windows / focus) before acting. Never invent a different workflow.",
    "Prefer accessibility refs over click_xy. Use screenshot only when the tree cannot name the control.",
    "Skip Amor's own windows. Never hang up a Voicee call. Never launch Codex Computer Use or any other automation app.",
    "When the skill is complete, stop calling tools and reply with a short confirmation.",
  ].join(" ");
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* fall through */
  }
  throw new Error(`Invalid tool arguments JSON: ${raw.slice(0, 180)}`);
}

function requiredString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing string argument: ${key}`);
  }
  return value;
}

function requiredNumber(args: Record<string, unknown>, key: string): number {
  const value = args[key];
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new Error(`Missing number argument: ${key}`);
  return n;
}

async function runBrowserTool(
  browser: BrowserHost,
  tool: string,
  args: Record<string, unknown>,
): Promise<{ text?: string; imageUrl?: string }> {
  const name = tool.includes("__")
    ? tool.split("__").slice(1).join("__")
    : tool.replace(/^openbot_browser[._]/, "");
  switch (name) {
    case "open": {
      const tab = await browser.open(requiredString(args, "url"));
      return { text: JSON.stringify({ tab }) };
    }
    case "list_tabs":
      return {
        text: JSON.stringify({
          tabs: browser.listTabs(),
          activeTabId: browser.activeTabId,
        }),
      };
    case "snapshot": {
      const snapshot = await browser.snapshot(requiredString(args, "tabId"));
      return { text: JSON.stringify(snapshot) };
    }
    case "act": {
      const tabId = requiredString(args, "tabId");
      const revision = requiredNumber(args, "revision");
      const action = args.action;
      const snapshot = await browser.act(tabId, revision, action as never);
      return { text: JSON.stringify(snapshot) };
    }
    case "screenshot": {
      const imageUrl = await browser.screenshot(requiredString(args, "tabId"));
      return { text: JSON.stringify({ captured: true }), imageUrl };
    }
    case "close_tab": {
      await browser.close(requiredString(args, "tabId"));
      return { text: JSON.stringify({ closed: true }) };
    }
    default:
      throw new Error(`Unknown browser tool: ${tool}`);
  }
}

async function chatCompletions(
  config: EffectiveLlmConfig,
  messages: OpenAiMessage[],
  tools: unknown[],
  signal: AbortSignal,
): Promise<{
  message: OpenAiMessage;
  finishReason: string | null;
}> {
  const res = await fetch(`${config.baseURL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    signal,
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      messages,
      tools,
      tool_choice: "auto",
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(text.trim().slice(0, 500) || `LLM HTTP ${res.status}`);
  }
  let body: {
    choices?: Array<{
      finish_reason?: string | null;
      message?: OpenAiMessage;
    }>;
  };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    throw new Error("LLM returned non-JSON envelope");
  }
  const choice = body.choices?.[0];
  if (!choice?.message) throw new Error("LLM returned empty message");
  return { message: choice.message, finishReason: choice.finish_reason ?? null };
}

async function anthropicMessages(
  config: EffectiveLlmConfig,
  messages: OpenAiMessage[],
  tools: Array<{ type: "function"; function: { name: string; description: string; parameters: unknown } }>,
  signal: AbortSignal,
): Promise<{
  message: OpenAiMessage;
  finishReason: string | null;
}> {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");
  const converted: unknown[] = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "tool") {
      converted.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: message.tool_call_id,
            content: typeof message.content === "string" ? message.content : JSON.stringify(message.content),
          },
        ],
      });
      continue;
    }
    if (message.role === "assistant" && message.tool_calls?.length) {
      const content: unknown[] = [];
      if (typeof message.content === "string" && message.content.trim()) {
        content.push({ type: "text", text: message.content });
      }
      for (const call of message.tool_calls) {
        content.push({
          type: "tool_use",
          id: call.id,
          name: call.function.name,
          input: parseArgs(call.function.arguments || "{}"),
        });
      }
      converted.push({ role: "assistant", content });
      continue;
    }
    if (message.role === "user" || message.role === "assistant") {
      if (typeof message.content === "string") {
        converted.push({ role: message.role, content: message.content });
      } else if (Array.isArray(message.content)) {
        converted.push({
          role: message.role,
          content: message.content.map((part) => {
            if (part.type === "image_url" && part.image_url?.url) {
              const url = part.image_url.url;
              const m = /^data:([^;]+);base64,(.+)$/.exec(url);
              if (m) {
                return {
                  type: "image",
                  source: { type: "base64", media_type: m[1], data: m[2] },
                };
              }
            }
            return { type: "text", text: part.text || "" };
          }),
        });
      }
    }
  }

  const res = await fetch(`${config.baseURL.replace(/\/$/, "")}/v1/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.apiKey,
      "anthropic-version": "2023-06-01",
    },
    signal,
    body: JSON.stringify({
      model: config.model,
      max_tokens: 4096,
      system: system || undefined,
      tools: tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters,
      })),
      messages: converted,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(text.trim().slice(0, 500) || `Anthropic HTTP ${res.status}`);
  }
  let body: {
    stop_reason?: string | null;
    content?: Array<{
      type: string;
      text?: string;
      id?: string;
      name?: string;
      input?: unknown;
    }>;
  };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    throw new Error("Anthropic returned non-JSON envelope");
  }
  const toolCalls: OpenAiToolCall[] = [];
  const texts: string[] = [];
  for (const block of body.content || []) {
    if (block.type === "text" && block.text) texts.push(block.text);
    if (block.type === "tool_use" && block.id && block.name) {
      toolCalls.push({
        id: block.id,
        type: "function",
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input ?? {}),
        },
      });
    }
  }
  return {
    message: {
      role: "assistant",
      content: texts.join("\n") || null,
      tool_calls: toolCalls.length ? toolCalls : undefined,
    },
    finishReason: body.stop_reason === "tool_use" ? "tool_calls" : body.stop_reason || null,
  };
}

export class LessonRunner {
  readonly #browser: BrowserHost;
  readonly #desktop: DesktopHost;
  #controller: AbortController | null = null;
  #runningLessonId: string | null = null;

  constructor(browser: BrowserHost, desktop: DesktopHost = new DesktopHost()) {
    this.#browser = browser;
    this.#desktop = desktop;
  }

  get runningLessonId(): string | null {
    return this.#runningLessonId;
  }

  cancel(): void {
    this.#controller?.abort();
  }

  async run(input: {
    lessonId: string;
    skillMarkdown: string;
    config: EffectiveLlmConfig;
    /** Refuses saves, sends and deletes, for workflows nobody demonstrated on purpose. */
    guard?: RunGuard;
    onProgress?: (progress: LessonRunProgress) => void;
  }): Promise<LessonRunResult> {
    if (this.#runningLessonId) {
      throw new Error("Another lesson is already running.");
    }
    const controller = new AbortController();
    this.#controller = controller;
    this.#runningLessonId = input.lessonId;
    const emit = (partial: Omit<LessonRunProgress, "lessonId">) => {
      input.onProgress?.({ lessonId: input.lessonId, ...partial });
    };

    const tools = [...BROWSER_TOOLS, ...AMOR_DESKTOP_TOOLS];
    const messages: OpenAiMessage[] = [
      { role: "system", content: systemPrompt() },
      {
        role: "user",
        content: [
          "Replay this Amor lesson skill on the user's computer.",
          "Follow the steps adaptively with snapshot → act. Do not invent a different workflow.",
          "",
          input.skillMarkdown,
        ].join("\n"),
      },
    ];

    let steps = 0;
    try {
      emit({
        phase: "running",
        message: `Calling ${input.config.model}…`,
        step: 0,
        model: input.config.model,
      });
      console.info("[lesson-run] start", {
        lessonId: input.lessonId,
        model: input.config.model,
        baseURL: input.config.baseURL,
        preset: input.config.preset,
      });

      while (steps < MAX_STEPS) {
        if (controller.signal.aborted) {
          emit({ phase: "cancelled", message: "Lesson run cancelled.", step: steps });
          return { ok: false, cancelled: true, message: "Cancelled.", steps };
        }

        const response =
          input.config.preset === "anthropic"
            ? await anthropicMessages(input.config, messages, tools as never, controller.signal)
            : await chatCompletions(input.config, messages, tools, controller.signal);

        const assistant = response.message;
        messages.push({
          role: "assistant",
          content: assistant.content ?? null,
          tool_calls: assistant.tool_calls,
        });

        const calls = assistant.tool_calls || [];
        if (calls.length === 0) {
          const text =
            typeof assistant.content === "string" && assistant.content.trim()
              ? assistant.content.trim()
              : "Lesson finished.";
          emit({ phase: "completed", message: text, step: steps, model: input.config.model });
          return { ok: true, cancelled: false, message: text, steps };
        }

        for (const call of calls) {
          steps += 1;
          const toolName = call.function.name;
          emit({
            phase: "running",
            message: `Tool ${toolName}`,
            step: steps,
            model: input.config.model,
          });
          console.info("[lesson-run] tool", { lessonId: input.lessonId, toolName, step: steps });

          let resultText = "";
          let imageUrl: string | undefined;
          try {
            const args = parseArgs(call.function.arguments || "{}");
            const refused = input.guard?.check(toolName, args);
            if (refused) {
              resultText = refused;
            } else if (toolName.startsWith("openbot_browser")) {
              const result = await runBrowserTool(this.#browser, toolName, args);
              resultText = result.text || "";
              imageUrl = result.imageUrl;
            } else if (toolName.startsWith("amor_desktop")) {
              const result = await this.#desktop.handleTool(toolName, args);
              resultText = result.text || "";
              imageUrl = result.imageUrl;
            } else {
              throw new Error(`Unknown tool: ${toolName}`);
            }
            if (!refused) input.guard?.saw(toolName, resultText);
          } catch (err) {
            resultText = `ERROR: ${err instanceof Error ? err.message : String(err)}`;
            console.warn("[lesson-run] tool failed", toolName, err);
          }

          if (imageUrl) {
            // Keep a short text result, then attach image on the next user turn for OpenAI.
            messages.push({
              role: "tool",
              tool_call_id: call.id,
              name: toolName,
              content: resultText || "ok",
            });
            messages.push({
              role: "user",
              content: [
                {
                  type: "text",
                  text: `Image for ${toolName} (${resultText}). Use it only if needed.`,
                },
                { type: "image_url", image_url: { url: imageUrl } },
              ],
            });
          } else {
            messages.push({
              role: "tool",
              tool_call_id: call.id,
              name: toolName,
              content: resultText || "ok",
            });
          }
        }
      }

      const message = `Stopped after ${MAX_STEPS} tool steps.`;
      emit({ phase: "failed", message, step: steps });
      return { ok: false, cancelled: false, message, steps };
    } catch (err) {
      if (controller.signal.aborted) {
        emit({ phase: "cancelled", message: "Lesson run cancelled.", step: steps });
        return { ok: false, cancelled: true, message: "Cancelled.", steps };
      }
      const message = err instanceof Error ? err.message : String(err);
      console.error("[lesson-run] failed", err);
      emit({ phase: "failed", message, step: steps });
      return { ok: false, cancelled: false, message, steps };
    } finally {
      this.#controller = null;
      this.#runningLessonId = null;
    }
  }
}
