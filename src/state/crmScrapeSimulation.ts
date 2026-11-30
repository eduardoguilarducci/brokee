import type { CustomerProfile, InsightsSnapshot, Quote } from "../api/client";
import { DEMO_RECENT_CONTACTS } from "./recentContacts";

export type CrmGatherStageId =
  | "open_crm"
  | "search_phone"
  | "customer_profile"
  | "policies"
  | "premiums"
  | "quotes"
  | "insights"
  | "done";

export type CrmGatherStage = {
  id: CrmGatherStageId;
  label: string;
  detail: string;
  url: string;
  title: string;
  /** Delay before advancing to the next stage (ms). */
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
};

const CRM_HOST = "https://crm.agency.local";

export function buildCrmGatherStages(phone: string, customerHint?: string): CrmGatherStage[] {
  const q = encodeURIComponent(phone);
  const name = customerHint || "customer";
  return [
    {
      id: "open_crm",
      label: "Opening CRM",
      detail: "Navigator launching agency CRM…",
      url: `${CRM_HOST}/login`,
      title: "Agency CRM · Sign in",
      durationMs: 1100,
      percent: 8,
    },
    {
      id: "search_phone",
      label: "Looking up number",
      detail: `Searching contacts for ${phone}…`,
      url: `${CRM_HOST}/search?q=${q}`,
      title: "CRM · Contact search",
      durationMs: 1300,
      percent: 22,
    },
    {
      id: "customer_profile",
      label: "Gathering customer profile",
      detail: `Loading profile card for ${name}…`,
      url: `${CRM_HOST}/contacts/match`,
      title: "CRM · Customer profile",
      durationMs: 1400,
      percent: 40,
    },
    {
      id: "policies",
      label: "Loading insurance policies",
      detail: "Reading active policies & coverage…",
      url: `${CRM_HOST}/policies/active`,
      title: "CRM · Policies",
      durationMs: 1200,
      percent: 55,
    },
    {
      id: "premiums",
      label: "Retrieving premium & renewal",
      detail: "Pulling current premium and renewal date…",
      url: `${CRM_HOST}/billing/premium`,
      title: "CRM · Billing",
      durationMs: 1200,
      percent: 70,
    },
    {
      id: "quotes",
      label: "Comparing open quotes",
      detail: "Fetching carrier quotes & savings…",
      url: `${CRM_HOST}/quotes/open`,
      title: "CRM · Quotes desk",
      durationMs: 1300,
      percent: 85,
    },
    {
      id: "insights",
      label: "Extracting live insights",
      detail: "Summarizing opportunity signals…",
      url: `${CRM_HOST}/insights/live`,
      title: "CRM · Insights",
      durationMs: 1100,
      percent: 95,
    },
    {
      id: "done",
      label: "Customer brief ready",
      detail: "Navigator finished — data synced to call view.",
      url: `${CRM_HOST}/contacts/brief`,
      title: "CRM · Brief ready",
      durationMs: 600,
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
      recordUrl: `${CRM_HOST}/contacts/eduardo-guilar`,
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
      recordUrl: `${CRM_HOST}/contacts/alice-mendes`,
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
      recordUrl: `${CRM_HOST}/contacts/bruno-costa`,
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
      recordUrl: `${CRM_HOST}/contacts/clara-nguyen`,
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
      recordUrl: `${CRM_HOST}/contacts/diego-alvarez`,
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
      recordUrl: `${CRM_HOST}/contacts/simulated`,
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
): CustomerProfile {
  const base = emptyGatherProfile(phone);
  const done = new Set(completed);

  if (!done.has("customer_profile") && !done.has("done")) {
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
    recordUrl: fixture.profile.recordUrl,
    notes: fixture.profile.notes,
  };

  if (done.has("policies") || done.has("done")) {
    next = {
      ...next,
      currentPolicies: fixture.profile.currentPolicies,
      pendingActions: fixture.profile.pendingActions,
    };
  }

  if (done.has("premiums") || done.has("done")) {
    next = {
      ...next,
      currentAnnualPremium: fixture.profile.currentAnnualPremium,
      currency: fixture.profile.currency || "USD",
      nextRenewalAt: fixture.profile.nextRenewalAt,
    };
  }

  if (done.has("quotes") || done.has("done")) {
    next = {
      ...next,
      openQuotes: fixture.quotes,
      crossSellOpportunities: fixture.profile.crossSellOpportunities,
    };
  }

  if (done.has("insights") || done.has("done")) {
    next = {
      ...next,
      lastConversationSummary: fixture.profile.lastConversationSummary,
      loadState: "known",
    };
  }

  if (done.has("done")) {
    next = { ...next, loadState: "known" };
  }

  return next;
}

export function quotesAfterStage(
  completed: CrmGatherStageId[],
  fixture: CrmFixture,
): Quote[] {
  if (completed.includes("quotes") || completed.includes("done")) return fixture.quotes;
  return [];
}

export function insightsAfterStage(
  callId: string,
  completed: CrmGatherStageId[],
  fixture: CrmFixture,
): InsightsSnapshot | null {
  if (!(completed.includes("insights") || completed.includes("done"))) return null;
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

export function initialCrmGather(callId: string, phone: string, customerHint?: string): CrmGatherSnapshot {
  const stages = buildCrmGatherStages(phone, customerHint);
  const stage = stages[0] ?? null;
  return {
    active: true,
    callId,
    phone,
    stageIndex: 0,
    stage,
    stages,
    percent: stage?.percent ?? 0,
    url: stage?.url ?? CRM_HOST,
    title: stage?.title ?? "Agency CRM",
    completedIds: [],
  };
}
