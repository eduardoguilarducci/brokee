/**
 * Lesson Run model configuration.
 * Settings UI + AMOR_LLM_* env; env wins when present.
 */

export type LlmPreset = "openai" | "xai" | "anthropic" | "custom";

export type LlmSettingsStored = {
  preset: LlmPreset;
  model: string;
  baseURL: string;
  /** Stored secret; never write into lessons or logs. */
  apiKey: string;
};

/** Renderer-safe view of settings (no full key). */
export type LlmSettingsView = {
  preset: LlmPreset;
  model: string;
  baseURL: string;
  apiKeySet: boolean;
  apiKeyHint: string;
  configured: boolean;
  /** Effective values after env merge (key still redacted). */
  effective: {
    preset: LlmPreset;
    model: string;
    baseURL: string;
    apiKeySet: boolean;
    apiKeyHint: string;
  };
  envOverrides: {
    apiKey: boolean;
    baseURL: boolean;
    model: boolean;
  };
};

export type EffectiveLlmConfig = {
  preset: LlmPreset;
  model: string;
  baseURL: string;
  apiKey: string;
};

export const LLM_PRESETS: Record<
  Exclude<LlmPreset, "custom">,
  { label: string; baseURL: string; defaultModel: string }
> = {
  openai: {
    label: "OpenAI",
    baseURL: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1",
  },
  xai: {
    label: "xAI (Grok)",
    baseURL: "https://api.x.ai/v1",
    defaultModel: "grok-4",
  },
  anthropic: {
    label: "Anthropic",
    baseURL: "https://api.anthropic.com",
    defaultModel: "claude-sonnet-4-5",
  },
};

export const DEFAULT_LLM_SETTINGS: LlmSettingsStored = {
  preset: "openai",
  model: LLM_PRESETS.openai.defaultModel,
  baseURL: LLM_PRESETS.openai.baseURL,
  apiKey: "",
};

export function isLlmPreset(value: unknown): value is LlmPreset {
  return value === "openai" || value === "xai" || value === "anthropic" || value === "custom";
}

export function presetBaseURL(preset: LlmPreset): string {
  if (preset === "custom") return "";
  return LLM_PRESETS[preset].baseURL;
}

export function presetDefaultModel(preset: LlmPreset): string {
  if (preset === "custom") return "";
  return LLM_PRESETS[preset].defaultModel;
}

export function normalizeStoredSettings(raw: unknown): LlmSettingsStored {
  const base = { ...DEFAULT_LLM_SETTINGS };
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  if (isLlmPreset(obj.preset)) base.preset = obj.preset;
  if (typeof obj.model === "string") base.model = obj.model.trim();
  if (typeof obj.baseURL === "string") {
    base.baseURL = obj.baseURL.trim().replace(/\/$/, "");
  }
  if (typeof obj.apiKey === "string") base.apiKey = obj.apiKey.trim();
  if (base.preset !== "custom" && !base.baseURL) {
    base.baseURL = presetBaseURL(base.preset);
  }
  if (base.preset !== "custom" && !base.model) {
    base.model = presetDefaultModel(base.preset);
  }
  return base;
}

export function apiKeyHint(apiKey: string): string {
  const key = apiKey.trim();
  if (!key) return "";
  if (key.length <= 4) return "••••";
  return `••••${key.slice(-4)}`;
}

function envHas(env: NodeJS.ProcessEnv, key: string): boolean {
  const value = env[key];
  return typeof value === "string" && value.trim().length > 0;
}

export function resolveEffectiveLlmConfig(
  stored: LlmSettingsStored,
  env: NodeJS.ProcessEnv = process.env,
): EffectiveLlmConfig | null {
  const envKey = (
    env.AMOR_LLM_API_KEY ||
    env.BROKEE_LLM_API_KEY ||
    env.OPENAI_API_KEY ||
    ""
  ).trim();
  const apiKey = envKey || stored.apiKey.trim();
  if (!apiKey) return null;

  const envBase = (env.AMOR_LLM_BASE_URL || env.BROKEE_LLM_BASE_URL || "")
    .trim()
    .replace(/\/$/, "");
  const envModel = (env.AMOR_LLM_MODEL || env.BROKEE_LLM_MODEL || "").trim();

  let preset = stored.preset;
  let baseURL = envBase || stored.baseURL.trim().replace(/\/$/, "");
  let model = envModel || stored.model.trim();

  if (envBase) {
    // Keep preset when it still matches; otherwise treat as custom endpoint.
    const matchesPreset = (Object.keys(LLM_PRESETS) as Array<Exclude<LlmPreset, "custom">>).some(
      (id) => LLM_PRESETS[id].baseURL === envBase,
    );
    if (!matchesPreset) preset = "custom";
  }

  if (!baseURL) {
    if (preset !== "custom") baseURL = presetBaseURL(preset);
  }
  if (!model) {
    if (preset !== "custom") model = presetDefaultModel(preset);
  }
  if (!baseURL || !model) return null;

  return { preset, model, baseURL, apiKey };
}

export function toLlmSettingsView(
  stored: LlmSettingsStored,
  env: NodeJS.ProcessEnv = process.env,
): LlmSettingsView {
  const effective = resolveEffectiveLlmConfig(stored, env);
  const envOverrides = {
    apiKey:
      envHas(env, "AMOR_LLM_API_KEY") ||
      envHas(env, "BROKEE_LLM_API_KEY") ||
      envHas(env, "OPENAI_API_KEY"),
    baseURL: envHas(env, "AMOR_LLM_BASE_URL") || envHas(env, "BROKEE_LLM_BASE_URL"),
    model: envHas(env, "AMOR_LLM_MODEL") || envHas(env, "BROKEE_LLM_MODEL"),
  };
  return {
    preset: stored.preset,
    model: stored.model,
    baseURL: stored.baseURL,
    apiKeySet: stored.apiKey.trim().length > 0,
    apiKeyHint: apiKeyHint(stored.apiKey),
    configured: !!effective,
    effective: effective
      ? {
          preset: effective.preset,
          model: effective.model,
          baseURL: effective.baseURL,
          apiKeySet: true,
          apiKeyHint: apiKeyHint(effective.apiKey),
        }
      : {
          preset: stored.preset,
          model: stored.model,
          baseURL: stored.baseURL,
          apiKeySet: false,
          apiKeyHint: "",
        },
    envOverrides,
  };
}

export type LlmSettingsPatch = {
  preset?: LlmPreset;
  model?: string;
  baseURL?: string;
  /** Omit or pass null to leave unchanged; empty string clears. */
  apiKey?: string | null;
};

export function applyLlmSettingsPatch(
  current: LlmSettingsStored,
  patch: LlmSettingsPatch,
): LlmSettingsStored {
  const next = { ...current };
  if (patch.preset !== undefined) {
    if (!isLlmPreset(patch.preset)) throw new Error("Invalid LLM preset.");
    next.preset = patch.preset;
    if (patch.preset !== "custom") {
      if (patch.baseURL === undefined) next.baseURL = presetBaseURL(patch.preset);
      if (patch.model === undefined || !patch.model.trim()) {
        next.model = presetDefaultModel(patch.preset);
      }
    }
  }
  if (typeof patch.model === "string") next.model = patch.model.trim();
  if (typeof patch.baseURL === "string") {
    next.baseURL = patch.baseURL.trim().replace(/\/$/, "");
  }
  if (patch.apiKey !== undefined && patch.apiKey !== null) {
    next.apiKey = patch.apiKey.trim();
  }
  return normalizeStoredSettings(next);
}
