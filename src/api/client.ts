export type CallView = {
  id: string;
  destination: string;
  callerId: string;
  direction?: string;
  state: string;
  muted: boolean;
  pttActive?: boolean;
  transcription: boolean;
  transcriptionLanguage?: string;
  transcriptionStatus?: string;
  createdAt: string;
  updatedAt: string;
  endedAt?: string;
  failReason?: string;
  transcripts?: TranscriptEntry[];
};

export type CallHistoryItem = {
  callId: string;
  callerId?: string;
  destination?: string;
  direction?: string;
  status?: string;
  transcriptionStatus?: string;
  createdAt?: string;
  durationMs?: number | null;
};

export type TranscriptDocument = {
  callId: string;
  completeness?: string;
  segments: {
    segmentId: string;
    speaker: string;
    text: string;
    language?: string;
    startMs?: number;
    endMs?: number;
  }[];
};

export type CallMetricsDocument = Record<string, unknown>;

export type JournalEvent = {
  eventId?: string;
  sequence?: number;
  type: string;
  timestamp?: string;
  data?: Record<string, unknown>;
};

export type TranscriptEntry = {
  direction: string;
  text: string;
  final: boolean;
  simulated?: boolean;
  sequence?: number;
  startMs?: number;
  endMs?: number;
  language?: string;
  confidence?: number;
};

export type PlatformEvent = {
  type: string;
  callId?: string;
  sequence?: number;
  timestamp?: string;
  data?: Record<string, unknown>;
};

export type InsightsSnapshot = {
  callId: string;
  summary: string;
  topics: string[];
  actionItems: string[];
  sentiment: string;
  finalCount: number;
  simulated: boolean;
};

export type Quote = {
  id: string;
  carrier: string;
  product: string;
  premiumMonthly: number;
  deductible: number;
  coverage: string;
  simulated: boolean;
  notes?: string;
};

export type QuoteCompare = {
  contactId: string;
  quotes: Quote[];
  bestId: string;
  rationale: string;
  simulated: boolean;
};

export type InsurancePolicy = {
  policyId?: string | null;
  type: string;
  carrier?: string | null;
  status: string;
  effectiveDate?: string | null;
  expirationDate?: string | null;
  annualPremium?: number | null;
  currency?: string;
};

export type CustomerProfile = {
  contactId?: string | null;
  phoneNumber: string;
  fullName?: string | null;
  relationshipStatus?: string;
  lastContactAt?: string | null;
  previousCallCount?: number | null;
  currentPolicies?: InsurancePolicy[] | null;
  previousPolicies?: InsurancePolicy[] | null;
  nextRenewalAt?: string | null;
  currentAnnualPremium?: number | null;
  currency?: string;
  openQuotes?: Quote[] | null;
  pendingActions?: string[] | null;
  lastConversationSummary?: string | null;
  crossSellOpportunities?: string[] | null;
  /** Unique broker-form quote issued during the live on-call gather. */
  brokerQuoteNumber?: string | null;
  loadState: "loading" | "unknown" | "known" | "partial" | "unavailable";
  recordUrl?: string | null;
  notes?: string | null;
  /** One line about the customer from their CRM record ("Homestead, FL · client since 2019 · Customer"). */
  crmSummary?: string | null;
  /** A few more lines from the CRM record, as the CRM labels them (never invented). */
  crmFields?: Array<{ label: string; value: string }> | null;
  /** The CRM's most recent note, when the record has one. */
  crmNote?: string | null;
};

export type AgentTurn = {
  reply: string;
  state: string;
  tools?: { tool: string; ok: boolean; message: string; error?: string; data?: unknown }[];
  context?: Record<string, unknown>;
  simulated: boolean;
};

export type BrowserProgress = {
  actionId: string;
  phase: string;
  message: string;
  percent: number;
  url?: string;
  title?: string;
  error?: string;
};

export type CatalogBotKind = "hub" | "specialist";

export type CatalogBot = {
  id: string;
  name: string;
  role: string;
  description: string;
  model?: string;
  reasoningEffort?: string;
  avatarColor?: string;
  avatarShape?: string;
  kind: CatalogBotKind;
  updatedAt: string;
  revision: number;
};

export type CreateCatalogBotInput = {
  id?: string;
  name: string;
  role?: string;
  description?: string;
  model?: string;
  reasoningEffort?: string;
  avatarColor?: string;
  avatarShape?: string;
  kind?: CatalogBotKind;
};

export type PatchCatalogBotInput = {
  name?: string;
  role?: string;
  description?: string;
  model?: string;
  reasoningEffort?: string;
  avatarColor?: string;
  avatarShape?: string;
};

export type CatalogLessonStatus = "captured" | "draft" | "reviewed" | "tested";

export type CatalogLesson = {
  id: string;
  title: string;
  status: CatalogLessonStatus;
  surfaces: Array<"navigator" | "desktop">;
  startedAt: string;
  stoppedAt: string | null;
  durationMs: number;
  stepCount: number;
  frameCount: number;
  updatedAt: string;
  revision: number;
};

export type PutCatalogLessonInput = {
  title: string;
  status: CatalogLessonStatus;
  surfaces: Array<"navigator" | "desktop">;
  startedAt: string;
  stoppedAt?: string | null;
  durationMs: number;
  stepCount: number;
  frameCount: number;
  trace: unknown;
  events: string;
  narration?: string;
  lesson: unknown;
  skill?: unknown;
  skillMarkdown?: string;
};

export type LessonBundle = {
  catalog: CatalogLesson;
  trace: unknown;
  events: string;
  narration?: string;
  lesson: unknown;
  skill?: unknown;
  skillMarkdown?: string;
  frames: string[];
};

async function parseJSON<T>(res: Response): Promise<T> {
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(text.trim() || res.statusText || `HTTP ${res.status}`);
      }
      throw new Error(`Invalid JSON response (HTTP ${res.status})`);
    }
  }
  if (!res.ok) {
    const errBody = body as { error?: { message?: string } } | null;
    const msg = errBody?.error?.message || text.trim() || res.statusText || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return body as T;
}

export type ClientOptions = {
  apiToken?: string;
};

export function createClient(baseURL: string, options: ClientOptions = {}) {
  const authHeaders = (): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (options.apiToken) {
      h.Authorization = `Bearer ${options.apiToken}`;
    }
    return h;
  };

  const api = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const res = await fetch(`${baseURL}${path}`, {
      ...init,
      headers: { ...authHeaders(), ...(init?.headers || {}) },
    });
    return parseJSON<T>(res);
  };

  return {
    baseURL,
    apiToken: options.apiToken || "",
    health: () => api<{ status: string }>("/healthz"),
    config: () => api<Record<string, unknown>>("/api/v1/config"),
    activeCall: async () => {
      const res = await fetch(`${baseURL}/api/v1/calls/active`, {
        headers: authHeaders(),
      });
      if (res.status === 404) return null;
      return parseJSON<CallView>(res);
    },
    dial: (
      to: string,
      opts?: {
        enableTranscription?: boolean;
        transcriptionLanguage?: string;
        transcriptionConsent?: boolean;
      },
    ) =>
      api<CallView>("/api/v1/calls", {
        method: "POST",
        body: JSON.stringify({
          to,
          enableTranscription: opts?.enableTranscription,
          transcriptionLanguage: opts?.transcriptionLanguage,
          transcriptionConsent: opts?.transcriptionConsent,
        }),
      }),
    hangup: (id: string) => api(`/api/v1/calls/${id}`, { method: "DELETE" }),
    mute: (id: string) => api(`/api/v1/calls/${id}/mute`, { method: "POST" }),
    unmute: (id: string) => api(`/api/v1/calls/${id}/unmute`, { method: "POST" }),
    pttStart: (id: string) => api(`/api/v1/calls/${id}/ptt/start`, { method: "POST" }),
    pttEnd: (id: string) => api(`/api/v1/calls/${id}/ptt/end`, { method: "POST" }),
    listHistory: (params?: { limit?: number; offset?: number }) => {
      const q = new URLSearchParams();
      if (params?.limit != null) q.set("limit", String(params.limit));
      if (params?.offset != null) q.set("offset", String(params.offset));
      const qs = q.toString();
      return api<{
        items: CallHistoryItem[];
        total: number;
        limit: number;
        offset: number;
        hasMore: boolean;
      }>(`/api/v1/calls/history${qs ? `?${qs}` : ""}`);
    },
    getCall: (id: string) => api<CallView>(`/api/v1/calls/${id}`),
    getTranscript: (id: string) => api<TranscriptDocument>(`/api/v1/calls/${id}/transcript`),
    getMetrics: (id: string) => api<CallMetricsDocument>(`/api/v1/calls/${id}/metrics`),
    getEvents: (id: string) =>
      api<{ callId: string; events: JournalEvent[] }>(`/api/v1/calls/${id}/events`),
    deleteHistory: (id: string) =>
      api<{ ok: boolean; id: string }>(`/api/v1/calls/${id}/history`, { method: "DELETE" }),
    getProfile: (opts: { phone: string; excludeCallId?: string; direction?: string }) => {
      const q = new URLSearchParams({ phone: opts.phone });
      if (opts.excludeCallId) q.set("excludeCallId", opts.excludeCallId);
      if (opts.direction) q.set("direction", opts.direction);
      return api<CustomerProfile>(`/api/v1/profile?${q.toString()}`);
    },
    searchContacts: (query: string) =>
      api<{ contacts: { id: string; name: string; phone: string }[] }>(
        `/api/v1/contacts?q=${encodeURIComponent(query)}`,
      ),
    insights: (id: string) =>
      api<{ ready: boolean; insights?: InsightsSnapshot }>(`/api/v1/calls/${id}/insights`),
    quotes: (contactId: string) =>
      api<{ quotes: Quote[]; simulated: boolean }>(`/api/v1/quotes?contactId=${encodeURIComponent(contactId)}`),
    compareQuotes: (contactId: string) =>
      api<QuoteCompare>(`/api/v1/quotes/compare?contactId=${encodeURIComponent(contactId)}`),
    agentTurn: (text: string) =>
      api<AgentTurn>("/api/v1/agent/turn", { method: "POST", body: JSON.stringify({ text }) }),
    agentContext: () => api<{ state: string; context: Record<string, unknown> }>("/api/v1/agent/context"),
    listBots: () => api<{ bots: CatalogBot[] }>("/api/v1/bots"),
    getBot: (id: string) => api<CatalogBot>(`/api/v1/bots/${encodeURIComponent(id)}`),
    createBot: (input: CreateCatalogBotInput) =>
      api<CatalogBot>("/api/v1/bots", { method: "POST", body: JSON.stringify(input) }),
    patchBot: (id: string, input: PatchCatalogBotInput) =>
      api<CatalogBot>(`/api/v1/bots/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    deleteBot: (id: string) =>
      api<void>(`/api/v1/bots/${encodeURIComponent(id)}`, { method: "DELETE" }),
    listLessons: () => api<{ lessons: CatalogLesson[] }>("/api/v1/lessons"),
    getLesson: (id: string) =>
      api<LessonBundle>(`/api/v1/lessons/${encodeURIComponent(id)}`),
    putLesson: (id: string, input: PutCatalogLessonInput) =>
      api<CatalogLesson>(`/api/v1/lessons/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    deleteLesson: (id: string) =>
      api<void>(`/api/v1/lessons/${encodeURIComponent(id)}`, { method: "DELETE" }),
    putLessonFrame: async (id: string, name: string, bytes: ArrayBuffer | Uint8Array) => {
      const headers: Record<string, string> = {
        "Content-Type": name.endsWith(".png") ? "image/png" : "image/webp",
      };
      if (options.apiToken) {
        headers.Authorization = `Bearer ${options.apiToken}`;
      }
      const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const copy = new Uint8Array(source.byteLength);
      copy.set(source);
      const res = await fetch(
        `${baseURL}/api/v1/lessons/${encodeURIComponent(id)}/frames/${encodeURIComponent(name)}`,
        {
          method: "PUT",
          headers,
          body: new Blob([copy], { type: headers["Content-Type"] }),
        },
      );
      return parseJSON<CatalogLesson>(res);
    },
    getLessonFrame: async (id: string, name: string): Promise<Uint8Array> => {
      const headers: Record<string, string> = {};
      if (options.apiToken) {
        headers.Authorization = `Bearer ${options.apiToken}`;
      }
      const res = await fetch(
        `${baseURL}/api/v1/lessons/${encodeURIComponent(id)}/frames/${encodeURIComponent(name)}`,
        { headers },
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text.trim() || res.statusText || `HTTP ${res.status}`);
      }
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

export type VoiceeClient = ReturnType<typeof createClient>;

export function connectEvents(
  baseURL: string,
  onEvent: (evt: PlatformEvent) => void,
  onStatus: (ok: boolean) => void,
  apiToken?: string,
): () => void {
  const u = new URL(baseURL.replace(/^http/, "ws").replace(/\/$/, "") + "/ws/events");
  if (apiToken) u.searchParams.set("token", apiToken);
  const wsURL = u.toString();
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(wsURL);
    ws.onopen = () => {
      retry = 0;
      onStatus(true);
    };
    ws.onclose = () => {
      onStatus(false);
      if (closed) return;
      const delay = Math.min(4000, 300 + retry * 400);
      retry += 1;
      setTimeout(connect, delay);
    };
    ws.onerror = () => {
      onStatus(false);
    };
    ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(String(msg.data)) as PlatformEvent;
        onEvent(data);
      } catch {
        // ignore malformed
      }
    };
  };

  connect();
  return () => {
    closed = true;
    ws?.close();
  };
}
