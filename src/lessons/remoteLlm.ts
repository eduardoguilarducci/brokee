/**
 * OpenAI-compatible chat client for Amor lesson Learn.
 * Lesson Run uses Settings / AMOR_LLM_* via modelSettings + electron/lessonRunner.
 * Inference runs on the provider (API); the desktop only sends payloads.
 */

export type RemoteLlmConfig = {
  apiKey: string;
  baseURL: string;
  model: string;
};

export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | ChatContentPart[];
};

export function readRemoteLlmConfig(
  env: NodeJS.ProcessEnv = process.env,
): RemoteLlmConfig | null {
  const apiKey = (
    env.AMOR_LLM_API_KEY ||
    env.BROKEE_LLM_API_KEY ||
    env.OPENAI_API_KEY ||
    ""
  ).trim();
  if (!apiKey) return null;
  const baseURL = (
    env.AMOR_LLM_BASE_URL ||
    env.BROKEE_LLM_BASE_URL ||
    "https://api.openai.com/v1"
  ).replace(/\/$/, "");
  const model = (env.AMOR_LLM_MODEL || env.BROKEE_LLM_MODEL || "gpt-4o").trim() || "gpt-4o";
  return { apiKey, baseURL, model };
}

export function remoteLlmConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!readRemoteLlmConfig(env);
}

export async function chatCompletionJson<T>(
  config: RemoteLlmConfig,
  messages: ChatMessage[],
  opts?: { temperature?: number; signal?: AbortSignal },
): Promise<T> {
  const res = await fetch(`${config.baseURL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    signal: opts?.signal,
    body: JSON.stringify({
      model: config.model,
      temperature: opts?.temperature ?? 0.2,
      response_format: { type: "json_object" },
      messages,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(text.trim() || `LLM HTTP ${res.status}`);
  }
  let body: {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    throw new Error("LLM returned non-JSON envelope");
  }
  const content = body.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") {
    throw new Error("LLM returned empty content");
  }
  try {
    return JSON.parse(content) as T;
  } catch {
    throw new Error("LLM content was not valid JSON");
  }
}

/** Build a data-URL for a PNG/WebP buffer. */
export function imageDataUrl(bytes: Uint8Array, mime: "image/png" | "image/webp"): string {
  const b64 = Buffer.from(bytes).toString("base64");
  return `data:${mime};base64,${b64}`;
}
