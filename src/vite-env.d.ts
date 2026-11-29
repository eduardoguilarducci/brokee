import type { CompanionAPI, VoiceeAgentAPI } from "../electron/preload";

declare global {
  interface Window {
    companion: CompanionAPI;
    voiceeAgent: VoiceeAgentAPI;
  }
}

export {};
