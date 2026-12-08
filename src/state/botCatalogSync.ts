/**
 * Cloud catalog ↔ local OpenBot BotStore reconcile.
 * Cloud owns portable identity/behavior; local keeps threadId / workspacePath.
 * Remote turn execution is intentionally out of scope (extension point later).
 */

import type {
  CatalogBot,
  CreateCatalogBotInput,
  PatchCatalogBotInput,
  VoiceeClient,
} from "../api/client";
import {
  isBotAvatarColor,
  type BotAvatarColor,
  type BotAvatarShape,
  type OpenBotBotSummary,
} from "./openBotBots";

export type LocalBotOps = {
  listBots: () => Promise<OpenBotBotSummary[]>;
  createBot: (input?: {
    id?: string;
    name?: string;
    role?: string;
    description?: string;
    avatarColor?: string;
    avatarShape?: string;
    model?: string;
    reasoningEffort?: string;
  }) => Promise<OpenBotBotSummary | null>;
  updateBot: (input: {
    botId: string;
    name?: string;
    role?: string;
    description?: string;
    avatarColor?: string;
    avatarShape?: string;
  }) => Promise<OpenBotBotSummary | null>;
  deleteBot: (botId: string) => Promise<void>;
};

export function isHubBot(bot: Pick<OpenBotBotSummary, "name" | "role">): boolean {
  const name = bot.name.trim().toLowerCase();
  const role = bot.role.trim().toLowerCase();
  return name === "brokee" || role === "brokee hub";
}

export function cloudIsNewer(cloud: CatalogBot, localUpdatedAt: string | null | undefined): boolean {
  if (!localUpdatedAt) return true;
  const localMs = Date.parse(localUpdatedAt);
  const cloudMs = Date.parse(cloud.updatedAt);
  if (Number.isNaN(localMs)) return true;
  if (Number.isNaN(cloudMs)) return cloud.revision > 0;
  return cloudMs >= localMs;
}

function portableFieldsFromCloud(cloud: CatalogBot): {
  name: string;
  role: string;
  description: string;
  avatarColor?: BotAvatarColor;
  avatarShape?: BotAvatarShape;
} {
  return {
    name: cloud.name,
    role: cloud.role,
    description: cloud.description || "",
    avatarColor: isBotAvatarColor(cloud.avatarColor) ? cloud.avatarColor : undefined,
    avatarShape: cloud.avatarShape as BotAvatarShape | undefined,
  };
}

function toCreateInput(bot: OpenBotBotSummary, kind: "hub" | "specialist" = "specialist"): CreateCatalogBotInput {
  return {
    id: bot.id,
    name: bot.name,
    role: bot.role,
    description: bot.description || "",
    avatarColor: bot.avatarColor,
    avatarShape: bot.avatarShape,
    kind,
  };
}

/**
 * Seed cloud from local specialists when the hub catalog is empty of specialists.
 * Prevents first pull from wiping desktop-only teammates.
 */
export async function seedCloudFromLocalIfNeeded(
  client: VoiceeClient,
  local: OpenBotBotSummary[],
  cloud: CatalogBot[],
): Promise<CatalogBot[]> {
  const cloudSpecs = cloud.filter((b) => b.kind === "specialist");
  const localSpecs = local.filter((b) => !isHubBot(b));
  if (cloudSpecs.length > 0 || localSpecs.length === 0) return cloud;

  const created: CatalogBot[] = [...cloud];
  for (const spec of localSpecs) {
    try {
      const bot = await client.createBot(toCreateInput(spec, "specialist"));
      created.push(bot);
    } catch {
      // Conflict / offline — continue; reconcile will be best-effort.
    }
  }
  try {
    const refreshed = await client.listBots();
    return refreshed.bots;
  } catch {
    return created;
  }
}

/**
 * Pull cloud catalog and mirror into local BotStore.
 * Hub is matched by identity (Brokee), not id. Specialists match by stable id.
 */
export async function reconcileFromCloud(
  client: VoiceeClient,
  ops: LocalBotOps,
  opts?: { mainBotId?: string | null },
): Promise<OpenBotBotSummary[]> {
  let cloud: CatalogBot[];
  try {
    cloud = (await client.listBots()).bots;
  } catch {
    return ops.listBots();
  }

  let local = await ops.listBots();
  cloud = await seedCloudFromLocalIfNeeded(client, local, cloud);
  local = await ops.listBots();

  const hubLocal =
    local.find((b) => (opts?.mainBotId ? b.id === opts.mainBotId : false)) ||
    local.find((b) => isHubBot(b)) ||
    null;
  const hubCloud = cloud.find((b) => b.kind === "hub") || null;

  if (hubLocal && hubCloud && cloudIsNewer(hubCloud, hubLocal.updatedAt)) {
    const fields = portableFieldsFromCloud(hubCloud);
    // Hub name/role stay Brokee locally; description + avatar may sync.
    await ops.updateBot({
      botId: hubLocal.id,
      description: fields.description,
      avatarColor: fields.avatarColor,
      avatarShape: fields.avatarShape,
    });
  }

  const cloudSpecs = cloud.filter((b) => b.kind === "specialist");
  const cloudIds = new Set(cloudSpecs.map((b) => b.id));
  const localById = new Map(local.map((b) => [b.id, b]));

  for (const cb of cloudSpecs) {
    const existing = localById.get(cb.id);
    const fields = portableFieldsFromCloud(cb);
    if (!existing) {
      await ops.createBot({
        id: cb.id,
        ...fields,
        model: cb.model,
        reasoningEffort: cb.reasoningEffort,
      });
      continue;
    }
    if (isHubBot(existing)) continue;
    if (!cloudIsNewer(cb, existing.updatedAt)) continue;
    await ops.updateBot({
      botId: existing.id,
      name: fields.name,
      role: fields.role,
      description: fields.description,
      avatarColor: fields.avatarColor,
      avatarShape: fields.avatarShape,
    });
  }

  local = await ops.listBots();
  for (const lb of local) {
    if (hubLocal && lb.id === hubLocal.id) continue;
    if (isHubBot(lb)) continue;
    if (!cloudIds.has(lb.id)) {
      try {
        await ops.deleteBot(lb.id);
      } catch {
        // Best-effort
      }
    }
  }

  return ops.listBots();
}

export async function createBotCloudFirst(
  client: VoiceeClient,
  ops: LocalBotOps,
  input: {
    name: string;
    role?: string;
    description?: string;
    avatarColor?: string;
    avatarShape?: string;
  },
): Promise<OpenBotBotSummary> {
  const cloud = await client.createBot({
    name: input.name,
    role: input.role,
    description: input.description,
    avatarColor: input.avatarColor,
    avatarShape: input.avatarShape,
    kind: "specialist",
  });
  const local = await ops.createBot({
    id: cloud.id,
    name: cloud.name,
    role: cloud.role,
    description: cloud.description,
    avatarColor: cloud.avatarColor,
    avatarShape: cloud.avatarShape,
    model: cloud.model,
    reasoningEffort: cloud.reasoningEffort,
  });
  if (!local) {
    throw new Error("Local bot mirror failed after cloud create.");
  }
  return local;
}

export async function updateBotCloudFirst(
  client: VoiceeClient,
  ops: LocalBotOps,
  input: {
    botId: string;
    cloudBotId?: string;
    name?: string;
    role?: string;
    description?: string;
    avatarColor?: string;
    avatarShape?: string;
    isHub?: boolean;
  },
): Promise<OpenBotBotSummary | null> {
  const patch: PatchCatalogBotInput = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.role !== undefined) patch.role = input.role;
  if (input.description !== undefined) patch.description = input.description;
  if (input.avatarColor !== undefined) patch.avatarColor = input.avatarColor;
  if (input.avatarShape !== undefined) patch.avatarShape = input.avatarShape;

  const cloudId = input.cloudBotId || input.botId;
  if (Object.keys(patch).length > 0) {
    if (input.isHub) {
      // Resolve hub catalog id (may differ from local hub id).
      const { bots } = await client.listBots();
      const hub = bots.find((b) => b.kind === "hub");
      if (hub) {
        await client.patchBot(hub.id, {
          description: patch.description,
          avatarColor: patch.avatarColor,
          avatarShape: patch.avatarShape,
          // Hub name/role locked server-side; omit rename.
        });
      }
    } else {
      await client.patchBot(cloudId, patch);
    }
  }

  return ops.updateBot({
    botId: input.botId,
    name: input.isHub ? undefined : input.name,
    role: input.isHub ? undefined : input.role,
    description: input.description,
    avatarColor: input.avatarColor,
    avatarShape: input.avatarShape,
  });
}

export async function deleteBotCloudFirst(
  client: VoiceeClient,
  ops: LocalBotOps,
  botId: string,
): Promise<void> {
  await client.deleteBot(botId);
  await ops.deleteBot(botId);
}

/** Upsert a locally created specialist into the cloud catalog (tool-created agents). */
export async function upsertLocalSpecialistToCloud(
  client: VoiceeClient,
  bot: OpenBotBotSummary,
): Promise<void> {
  if (isHubBot(bot)) return;
  try {
    await client.getBot(bot.id);
    await client.patchBot(bot.id, {
      name: bot.name,
      role: bot.role,
      description: bot.description || "",
      avatarColor: bot.avatarColor,
      avatarShape: bot.avatarShape,
    });
  } catch {
    await client.createBot(toCreateInput(bot, "specialist"));
  }
}
