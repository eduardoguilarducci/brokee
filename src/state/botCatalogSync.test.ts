import {
  cloudIsNewer,
  isHubBot,
  reconcileFromCloud,
  seedCloudFromLocalIfNeeded,
} from "./botCatalogSync";
import type { CatalogBot, VoiceeClient } from "../api/client";
import type { OpenBotBotSummary } from "./openBotBots";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(isHubBot({ name: "Brokee", role: "Brokee hub" }), "hub by name");
assert(isHubBot({ name: "Other", role: "Brokee hub" }), "hub by role");
assert(!isHubBot({ name: "Analyst", role: "Quotes" }), "specialist");

const cloud: CatalogBot = {
  id: "bot-1",
  name: "A",
  role: "R",
  description: "d",
  kind: "specialist",
  updatedAt: "2026-03-01T00:00:00.000Z",
  revision: 2,
};

assert(cloudIsNewer(cloud, null), "null local is older");
assert(cloudIsNewer(cloud, "2026-02-01T00:00:00.000Z"), "older local");
assert(!cloudIsNewer(cloud, "2026-04-01T00:00:00.000Z"), "newer local wins");

function bot(partial: Partial<OpenBotBotSummary> & { id: string; name: string }): OpenBotBotSummary {
  return {
    role: "",
    threadId: null,
    avatarShape: "pebble",
    avatarColor: "orange",
    ...partial,
  };
}

async function testReconcileAddUpdateDelete() {
  const local: OpenBotBotSummary[] = [
    bot({ id: "local-hub", name: "Brokee", role: "Brokee hub", description: "old", updatedAt: "2026-01-01T00:00:00.000Z" }),
    bot({ id: "bot-keep", name: "Keep", role: "S", description: "v1", updatedAt: "2026-01-01T00:00:00.000Z" }),
    bot({ id: "bot-gone", name: "Gone", role: "S" }),
  ];
  const cloudBots: CatalogBot[] = [
    {
      id: "bot-hub-brokee",
      name: "Brokee",
      role: "Brokee hub",
      description: "cloud hub remit",
      kind: "hub",
      updatedAt: "2026-06-01T00:00:00.000Z",
      revision: 3,
    },
    {
      id: "bot-keep",
      name: "Keep",
      role: "S",
      description: "v2",
      kind: "specialist",
      updatedAt: "2026-06-01T00:00:00.000Z",
      revision: 2,
      avatarColor: "green",
    },
    {
      id: "bot-new",
      name: "New",
      role: "S",
      description: "from cloud",
      kind: "specialist",
      updatedAt: "2026-06-01T00:00:00.000Z",
      revision: 1,
      avatarColor: "violet",
    },
  ];

  const ops = {
    listBots: async () => [...local],
    createBot: async (input?: { id?: string; name?: string; role?: string; description?: string; avatarColor?: string }) => {
      const created = bot({
        id: input?.id || "bot-x",
        name: input?.name || "New agent",
        role: input?.role || "",
        description: input?.description,
        avatarColor: (input?.avatarColor as OpenBotBotSummary["avatarColor"]) || "orange",
      });
      local.push(created);
      return created;
    },
    updateBot: async (input: {
      botId: string;
      name?: string;
      role?: string;
      description?: string;
      avatarColor?: string;
    }) => {
      const idx = local.findIndex((b) => b.id === input.botId);
      if (idx < 0) return null;
      const next = {
        ...local[idx]!,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.avatarColor
          ? { avatarColor: input.avatarColor as OpenBotBotSummary["avatarColor"] }
          : {}),
      };
      local[idx] = next;
      return next;
    },
    deleteBot: async (botId: string) => {
      const idx = local.findIndex((b) => b.id === botId);
      if (idx >= 0) local.splice(idx, 1);
    },
  };

  const client = {
    listBots: async () => ({ bots: cloudBots }),
    createBot: async () => {
      throw new Error("should not create during reconcile when cloud already has specialists");
    },
  } as unknown as VoiceeClient;

  const result = await reconcileFromCloud(client, ops, { mainBotId: "local-hub" });
  assert(result.some((b) => b.id === "bot-new"), "added cloud specialist");
  assert(result.some((b) => b.id === "bot-keep" && b.description === "v2"), "updated specialist");
  assert(!result.some((b) => b.id === "bot-gone"), "deleted absent specialist");
  const hub = result.find((b) => b.id === "local-hub");
  assert(hub?.description === "cloud hub remit", "hub description synced by identity");
}

async function testSeedCloudFromLocal() {
  const pushes: string[] = [];
  const client = {
    createBot: async (input: { id?: string }) => {
      pushes.push(input.id || "");
      return {
        id: input.id || "x",
        name: "S",
        role: "R",
        description: "",
        kind: "specialist" as const,
        updatedAt: new Date().toISOString(),
        revision: 1,
      };
    },
    listBots: async () => ({
      bots: [
        {
          id: "hub",
          name: "Brokee",
          role: "Brokee hub",
          description: "",
          kind: "hub" as const,
          updatedAt: new Date().toISOString(),
          revision: 1,
        },
        {
          id: "bot-local-1",
          name: "Local",
          role: "S",
          description: "",
          kind: "specialist" as const,
          updatedAt: new Date().toISOString(),
          revision: 1,
        },
      ],
    }),
  } as unknown as VoiceeClient;

  const seeded = await seedCloudFromLocalIfNeeded(
    client,
    [
      bot({ id: "hub-local", name: "Brokee", role: "Brokee hub" }),
      bot({ id: "bot-local-1", name: "Local", role: "S" }),
    ],
    [
      {
        id: "hub",
        name: "Brokee",
        role: "Brokee hub",
        description: "",
        kind: "hub",
        updatedAt: new Date().toISOString(),
        revision: 1,
      },
    ],
  );
  assert(pushes.includes("bot-local-1"), "seeded local specialist to empty cloud");
  assert(seeded.some((b) => b.id === "bot-local-1"), "refreshed list includes specialist");
}

await testReconcileAddUpdateDelete();
await testSeedCloudFromLocal();

console.log("botCatalogSync.test.ts: ok");
