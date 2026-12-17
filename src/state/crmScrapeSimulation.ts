import type { CustomerProfile, InsightsSnapshot, Quote } from "../api/client";
import {
  DEMO_INTAKE_URL,
  type BrokerFormPayload,
} from "./brokerForm";
import { DEMO_RECENT_CONTACTS } from "./recentContacts";

/** Demo target URL — Navigator LLM fills whatever form/workflow is there. */
const INTAKE_URL = DEMO_INTAKE_URL;

export type CrmGatherStageId =
  | "open_form"
  | "fill_name"
  | "fill_fields"
  | "fill_phone"
  | "submit_form"
  | "read_quote"
  | "done";

export type CrmGatherStage = {
  id: CrmGatherStageId;
  label: string;
  detail: string;
  url: string;
  title: string;
  /** Delay before advancing to the next stage (ms). Early stages only. */
  durationMs: number;
  percent: number;
};

export type CrmFixture = {
  phone: string;
  profile: Omit<CustomerProfile, "loadState" | "phoneNumber"> & {
    phoneNumber?: string;
  };
  quotes: Quote[];
  insights: Omit<InsightsSnapshot, "callId" | "finalCount">;
};

export type CrmGatherSnapshot = {
  active: boolean;
  callId: string;
  phone: string;
  stageIndex: number;
  stage: CrmGatherStage | null;
  stages: CrmGatherStage[];
  percent: number;
  url: string;
  title: string;
  completedIds: CrmGatherStageId[];
  /** Quote scraped from the form confirmation screen via Navigator. */
  brokerQuoteNumber?: string | null;
};

export function buildBrokerPayload(phone: string, fixture: CrmFixture): BrokerFormPayload {
  const fullName = fixture.profile.fullName || "Customer";
  // No date of birth: the demo has none, and Amor never makes one up.
  return {
    fullName,
    phoneNumber: phone,
  };
}

export function buildCrmGatherStages(phone: string, fixture: CrmFixture): CrmGatherStage[] {
  const payload = buildBrokerPayload(phone, fixture);
  const name = payload.fullName;

  // UI progress only — browser navigation/fill is driven by the LLM Navigator, not these URLs.
  return [
    {
      id: "open_form",
      label: "Opening intake",
      detail: "Navigator opening intake surface…",
      url: INTAKE_URL,
      title: "Intake",
      durationMs: 400,
      percent: 8,
    },
    {
      id: "fill_name",
      label: "Mapping customer context",
      detail: `Navigator applying call context · ${name}…`,
      url: INTAKE_URL,
      title: "Intake · Context",
      durationMs: 550,
      percent: 28,
    },
    {
      id: "fill_fields",
      label: "Filling required fields",
      detail: "Navigator filling visible form fields from context…",
      url: INTAKE_URL,
      title: "Intake · Fields",
      durationMs: 550,
      percent: 48,
    },
    {
      id: "fill_phone",
      label: "Completing intake fields",
      detail: `Navigator completing fields · ${phone}…`,
      url: INTAKE_URL,
      title: "Intake · Fields",
      durationMs: 550,
      percent: 62,
    },
    {
      id: "submit_form",
      label: "Submitting intake",
      detail: "Navigator submitting the intake workflow…",
      url: INTAKE_URL,
      title: "Intake · Submit",
      durationMs: 0,
      percent: 78,
    },
    {
      id: "read_quote",
      label: "Reading confirmation",
      detail: "Navigator reading confirmation / quote from the final screen…",
      url: INTAKE_URL,
      title: "Intake · Confirmation",
      durationMs: 0,
      percent: 92,
    },
    {
      id: "done",
      label: "Quote synced to call",
      detail: "Navigator finished — confirmation synced to customer card.",
      url: INTAKE_URL,
      title: "Intake · Done",
      durationMs: 0,
      percent: 100,
    },
  ];
}

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

/** Rich demo fixtures keyed by E.164 — powers the staged CRM scrape. */
export const CRM_FIXTURES: Record<string, CrmFixture> = {
  "+5511998959898": {
    phone: "+5511998959898",
    profile: {
      fullName: "Eduardo Guilar",
      relationshipStatus: "existing_customer",
      previousCallCount: 4,
      lastContactAt: daysFromNow(-18),
      nextRenewalAt: daysFromNow(15),
      currentAnnualPremium: 2480,
      currency: "USD",
      currentPolicies: [
        {
          type: "Home Insurance",
          carrier: "Pacific Mutual",
          status: "Renewal",
          policyId: "HM-44821",
          annualPremium: 2480,
          currency: "USD",
        },
      ],
      pendingActions: ["Renewal outreach", "Confirm deductible preference"],
      crossSellOpportunities: ["Bundle auto + home for extra savings"],
      lastConversationSummary: "Discussed renewal pricing; open to alternatives.",
      notes: "Prefers weekday evenings. Mentioned competitor quote ~$520 lower.",
      recordUrl: INTAKE_URL,
      contactId: "me-mobile",
    },
    quotes: [
      {
        id: "q-edu-1",
        carrier: "Harbor Shield",
        product: "Home · Premier",
        premiumMonthly: 265,
        deductible: 1000,
        coverage: "Dwelling $420k",
        simulated: true,
      },
      {
        id: "q-edu-2",
        carrier: "Summit Cover",
        product: "Home · Value",
        premiumMonthly: 215,
        deductible: 1500,
        coverage: "Dwelling $400k",
        simulated: true,
        notes: "Best annualized savings",
      },
    ],
    insights: {
      summary: "Price-sensitive renewal; wants to keep coverage while exploring alternatives.",
      topics: ["Price concern", "Keep coverage", "Open to alternatives"],
      actionItems: ["Present Summit Cover quote", "Confirm Dec 15 renewal"],
      sentiment: "cautious-open",
      simulated: true,
    },
  },
  "+5511987654321": {
    phone: "+5511987654321",
    profile: {
      fullName: "Alice Mendes",
      relationshipStatus: "existing_customer",
      previousCallCount: 7,
      lastContactAt: daysFromNow(-9),
      nextRenewalAt: daysFromNow(22),
      currentAnnualPremium: 3120,
      currency: "USD",
      currentPolicies: [
        {
          type: "Auto Insurance",
          carrier: "Acme Brokers",
          status: "Active",
          policyId: "AU-99210",
          annualPremium: 3120,
          currency: "USD",
        },
      ],
      pendingActions: ["Review multi-car discount"],
      crossSellOpportunities: ["Add renters endorsement"],
      notes: "Decision maker; asks for written quote summary.",
      recordUrl: INTAKE_URL,
      contactId: "alice",
    },
    quotes: [
      {
        id: "q-alice-1",
        carrier: "Roadwise",
        product: "Auto · Plus",
        premiumMonthly: 240,
        deductible: 500,
        coverage: "Full coverage",
        simulated: true,
      },
    ],
    insights: {
      summary: "Loyal customer evaluating multi-car discount before renewal.",
      topics: ["Loyalty", "Multi-car", "Written quote"],
      actionItems: ["Send written quote", "Confirm vehicle list"],
      sentiment: "positive",
      simulated: true,
    },
  },
  "+5511912345678": {
    phone: "+5511912345678",
    profile: {
      fullName: "Bruno Costa",
      relationshipStatus: "prospect",
      previousCallCount: 1,
      lastContactAt: daysFromNow(-40),
      nextRenewalAt: daysFromNow(45),
      currentAnnualPremium: 1890,
      currency: "USD",
      currentPolicies: [
        {
          type: "Home Insurance",
          carrier: "Horizon Seguros",
          status: "Quote",
          policyId: "QT-2201",
          annualPremium: 1890,
          currency: "USD",
        },
      ],
      pendingActions: ["Schedule inspection"],
      crossSellOpportunities: ["Umbrella policy"],
      recordUrl: INTAKE_URL,
      contactId: "bruno",
    },
    quotes: [
      {
        id: "q-bruno-1",
        carrier: "Horizon Seguros",
        product: "Home · Standard",
        premiumMonthly: 157.5,
        deductible: 2000,
        coverage: "Dwelling $310k",
        simulated: true,
      },
    ],
    insights: {
      summary: "Prospect comparing inspection timing before binding.",
      topics: ["Inspection", "New business", "Umbrella"],
      actionItems: ["Book inspection window"],
      sentiment: "curious",
      simulated: true,
    },
  },
  "+14155552671": {
    phone: "+14155552671",
    profile: {
      fullName: "Clara Nguyen",
      relationshipStatus: "existing_customer",
      previousCallCount: 12,
      lastContactAt: daysFromNow(-5),
      nextRenewalAt: daysFromNow(12),
      currentAnnualPremium: 2480,
      currency: "USD",
      currentPolicies: [
        {
          type: "Home Insurance",
          carrier: "Pacific Mutual",
          status: "Renewal",
          policyId: "HM-77102",
          annualPremium: 2480,
          currency: "USD",
        },
      ],
      pendingActions: ["Renewal", "Address rate increase"],
      crossSellOpportunities: ["Save with bundle"],
      notes: "Saw +28% renewal — shopping alternatives.",
      recordUrl: INTAKE_URL,
      contactId: "clara",
    },
    quotes: [
      {
        id: "q-clara-1",
        carrier: "Pacific Mutual",
        product: "Home · Renewal",
        premiumMonthly: 265,
        deductible: 1000,
        coverage: "Dwelling $450k",
        simulated: true,
      },
      {
        id: "q-clara-2",
        carrier: "Bay Guard",
        product: "Home · Select",
        premiumMonthly: 163.33,
        deductible: 1500,
        coverage: "Dwelling $450k",
        simulated: true,
        notes: "Save up to $520/yr",
      },
    ],
    insights: {
      summary: "Renewal sticker shock; open to switching if coverage holds.",
      topics: ["Price concern", "Keep coverage", "Open to alternatives"],
      actionItems: ["Walk Bay Guard quote", "Confirm Dec 15 due date"],
      sentiment: "frustrated-open",
      simulated: true,
    },
  },
  "+34612345678": {
    phone: "+34612345678",
    profile: {
      fullName: "Diego Alvarez",
      relationshipStatus: "existing_customer",
      previousCallCount: 3,
      lastContactAt: daysFromNow(-27),
      nextRenewalAt: daysFromNow(60),
      currentAnnualPremium: 1760,
      currency: "EUR",
      currentPolicies: [
        {
          type: "Auto Insurance",
          carrier: "Iberia Cover",
          status: "Active",
          policyId: "ES-44012",
          annualPremium: 1760,
          currency: "EUR",
        },
      ],
      pendingActions: ["EU green card renewal"],
      recordUrl: INTAKE_URL,
      contactId: "diego",
    },
    quotes: [
      {
        id: "q-diego-1",
        carrier: "Iberia Cover",
        product: "Auto · Comfort",
        premiumMonthly: 140,
        deductible: 400,
        coverage: "Comprehensive",
        simulated: true,
      },
    ],
    insights: {
      summary: "Stable account; green card paperwork outstanding.",
      topics: ["Paperwork", "Travel", "Retention"],
      actionItems: ["Confirm green card docs"],
      sentiment: "calm",
      simulated: true,
    },
  },
};

export function fixtureForPhone(phone: string): CrmFixture {
  const normalized = phone.trim();
  if (CRM_FIXTURES[normalized]) return CRM_FIXTURES[normalized];

  const known = DEMO_RECENT_CONTACTS.find((c) => c.phone === normalized);
  const fullName = known?.name || "John Smith";
  return {
    phone: normalized,
    profile: {
      fullName,
      relationshipStatus: "existing_customer",
      previousCallCount: 2,
      lastContactAt: daysFromNow(-14),
      nextRenewalAt: daysFromNow(15),
      currentAnnualPremium: 2480,
      currency: "USD",
      currentPolicies: [
        {
          type: "Home Insurance",
          carrier: "Pacific Mutual",
          status: "Renewal",
          policyId: "HM-10001",
          annualPremium: 2480,
          currency: "USD",
        },
      ],
      pendingActions: ["Renewal"],
      crossSellOpportunities: ["Save up to $520/yr with alternative carrier"],
      notes: "Simulated CRM record for dialed number.",
      recordUrl: INTAKE_URL,
      contactId: known?.id || "simulated",
    },
    quotes: [
      {
        id: "q-sim-renew",
        carrier: "Pacific Mutual",
        product: "Home · Renewal",
        premiumMonthly: 265,
        deductible: 1000,
        coverage: "Dwelling $420k",
        simulated: true,
      },
      {
        id: "q-sim-alt",
        carrier: "Bay Guard",
        product: "Home · Select",
        premiumMonthly: 163.33,
        deductible: 1500,
        coverage: "Dwelling $420k",
        simulated: true,
      },
    ],
    insights: {
      summary: "Renewal conversation — price concern with openness to alternatives.",
      topics: ["Price concern", "Keep coverage", "Open to alternatives"],
      actionItems: ["Present savings option", "Confirm renewal date"],
      sentiment: "cautious-open",
      simulated: true,
    },
  };
}

export function emptyGatherProfile(phone: string): CustomerProfile {
  return {
    phoneNumber: phone,
    loadState: "loading",
    relationshipStatus: "unknown",
    currency: "USD",
  };
}

/** Progressive profile patches applied as each stage completes. */
export function profileAfterStage(
  phone: string,
  completed: CrmGatherStageId[],
  fixture: CrmFixture,
  brokerQuoteNumber?: string | null,
): CustomerProfile {
  const base = emptyGatherProfile(phone);
  const done = new Set(completed);

  if (!done.has("fill_name") && !done.has("done")) {
    return base;
  }

  let next: CustomerProfile = {
    ...base,
    loadState: "partial",
    fullName: fixture.profile.fullName,
    contactId: fixture.profile.contactId,
    relationshipStatus: fixture.profile.relationshipStatus,
    previousCallCount: fixture.profile.previousCallCount,
    lastContactAt: fixture.profile.lastContactAt,
    recordUrl: fixture.profile.recordUrl || INTAKE_URL,
    notes: fixture.profile.notes,
  };

  if (done.has("fill_phone") || done.has("done")) {
    next = {
      ...next,
      currentPolicies: fixture.profile.currentPolicies,
      pendingActions: fixture.profile.pendingActions,
    };
  }

  if (done.has("submit_form") || done.has("done")) {
    next = {
      ...next,
      currentAnnualPremium: fixture.profile.currentAnnualPremium,
      currency: fixture.profile.currency || "USD",
      nextRenewalAt: fixture.profile.nextRenewalAt,
    };
  }

  if (done.has("read_quote") || done.has("done")) {
    next = {
      ...next,
      openQuotes: fixture.quotes,
      crossSellOpportunities: fixture.profile.crossSellOpportunities,
      brokerQuoteNumber: brokerQuoteNumber || undefined,
      lastConversationSummary: fixture.profile.lastConversationSummary,
      loadState: brokerQuoteNumber ? "known" : "partial",
    };
  }

  if (done.has("done")) {
    next = {
      ...next,
      loadState: "known",
      brokerQuoteNumber: brokerQuoteNumber || next.brokerQuoteNumber,
    };
  }

  return next;
}

export function quotesAfterStage(
  completed: CrmGatherStageId[],
  fixture: CrmFixture,
): Quote[] {
  if (completed.includes("read_quote") || completed.includes("done")) return fixture.quotes;
  return [];
}

export function insightsAfterStage(
  callId: string,
  completed: CrmGatherStageId[],
  fixture: CrmFixture,
): InsightsSnapshot | null {
  if (!(completed.includes("read_quote") || completed.includes("done"))) return null;
  return {
    callId,
    summary: fixture.insights.summary,
    topics: fixture.insights.topics,
    actionItems: fixture.insights.actionItems,
    sentiment: fixture.insights.sentiment,
    finalCount: 0,
    simulated: true,
  };
}

export function initialCrmGather(
  callId: string,
  phone: string,
  fixture: CrmFixture,
): CrmGatherSnapshot {
  const stages = buildCrmGatherStages(phone, fixture);
  const stage = stages[0] ?? null;
  return {
    active: true,
    callId,
    phone,
    stageIndex: 0,
    stage,
    stages,
    percent: stage?.percent ?? 0,
    url: stage?.url ?? INTAKE_URL,
    title: stage?.title ?? "My Broker Form",
    completedIds: [],
    brokerQuoteNumber: null,
  };
}
