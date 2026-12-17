/**
 * Pluggable capabilities the router can choose: direct API/MCP connectors and
 * realtime visual providers. Both are optional; the router explains when and
 * why it skipped them.
 */
import type { NavigationRequest, ObjectiveId } from "./types";

/** A direct, authorized integration (CRM API, MCP server). Fastest when present. */
export interface ApiConnector {
  readonly id: string;
  supports(objective: ObjectiveId, appId: string): boolean;
  run(req: NavigationRequest, signal: AbortSignal): Promise<{ ok: boolean; output: Record<string, string>; message: string }>;
}

/**
 * Realtime multimodal provider (streamed frames + audio, low-latency turns).
 * Used only where structure is not enough: canvas UIs, remote desktops,
 * PDFs, visual-only states. Kept provider-independent: Gemini Live is the
 * first candidate, OpenAI Realtime or a local model can implement the same port.
 */
export interface RealtimeVisualProvider {
  readonly id: string;
  /** Can it run now (key configured, flag on, network)? */
  availability(): { ok: boolean; reason: string };
  /**
   * Interpret the current frame for an objective and return a target
   * description (label/role/text), which the deterministic executor then
   * resolves. Providers never click or type themselves.
   */
  locate(input: { objective: string; question: string; frame: Uint8Array; mime: string; signal: AbortSignal }): Promise<{ label?: string; role?: string; text?: string; confidence: number }>;
}

/**
 * Gemini Live adapter placeholder. The evaluation (docs/navigation/ADR-004)
 * found that the forms Amor targets are DOM pages where structure is faster and
 * cheaper than video; the adapter reports itself unavailable until a key and
 * the realtime flag are set and the streaming client lands (rollout phase 3).
 */
export class GeminiLiveProvider implements RealtimeVisualProvider {
  readonly id = "gemini-live";
  constructor(private readonly opts: { apiKey?: string | null; enabled?: boolean } = {}) {}
  availability() {
    if (!this.opts.enabled) return { ok: false, reason: "Realtime visual mode is off (AMOR_NAV_REALTIME not set)." };
    if (!this.opts.apiKey) return { ok: false, reason: "No Gemini API key configured." };
    return { ok: false, reason: "Gemini Live streaming client is not built yet (rollout phase 3)." };
  }
  async locate(): Promise<{ confidence: number }> {
    throw new Error("Gemini Live adapter is not available.");
  }
}
