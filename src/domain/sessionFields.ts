import { nextPresentation } from "../machines/presentation";
import type { PresentationState } from "../machines/presentation";
import { NAVIGATOR_ID } from "../state/executionAgents";
import type { AgentExecStatus, OpenBotBotSummary } from "../state/openBotBots";
import { splitMainAndSubBots, statusFromAgentUI } from "../state/openBotBots";
import { rematchSpecialistColors } from "../state/toolbarPresentation";
import { chromeStore } from "../chrome/chromeStore";
import type { ChromeState } from "../chrome/chromeStore";
import { domainStore } from "./domainStore";
import type { DomainState } from "./domainStore";

type Update<T> = T | ((prev: T) => T);

function isUpdate<T>(value: Update<T>): value is (prev: T) => T {
  return typeof value === "function";
}

/**
 * Explicit per-bot status written by turn events.
 * `botStatuses` in the store is the resolved map (overrides + executor + UI).
 * Keeping the raw map here stops a resolved "idle" from sticking after Navigator finishes.
 */
let rawBotStatuses: Record<string, AgentExecStatus> = {};

export function getDomain(): DomainState {
  return domainStore.getState();
}

export function getChrome(): ChromeState {
  return chromeStore.getState();
}

export function setDomain<K extends keyof DomainState>(
  key: K,
  next: Update<DomainState[K]>,
): void {
  const before = domainStore.getState();
  const value = isUpdate(next) ? next(before[key]) : next;
  const current = domainStore.getState();
  if (Object.is(current[key], value)) return;
  writeWithDerived({ ...current, [key]: value }, chromeStore.getState());
}

export function patchDomain(
  patch: Partial<DomainState> | ((prev: DomainState) => Partial<DomainState>),
): void {
  const before = domainStore.getState();
  const partial = typeof patch === "function" ? patch(before) : patch;
  const current = domainStore.getState();
  let changed = false;
  const next: DomainState = { ...current };
  for (const key of Object.keys(partial) as Array<keyof DomainState>) {
    const value = partial[key];
    if (value === undefined) continue;
    if (Object.is(next[key], value)) continue;
    Object.assign(next, { [key]: value });
    changed = true;
  }
  if (!changed) return;
  writeWithDerived(next, chromeStore.getState());
}

export function setChrome<K extends keyof ChromeState>(
  key: K,
  next: Update<ChromeState[K]>,
): void {
  const before = chromeStore.getState();
  const value = isUpdate(next) ? next(before[key]) : next;
  const current = chromeStore.getState();
  if (Object.is(current[key], value)) return;
  writeWithDerived(domainStore.getState(), { ...current, [key]: value });
}

/** Merge several chrome keys in one notify — avoids stacked resize/IPC on collapse. */
export function patchChrome(patch: Partial<ChromeState>): void {
  const current = chromeStore.getState();
  let changed = false;
  const next: ChromeState = { ...current };
  for (const key of Object.keys(patch) as Array<keyof ChromeState>) {
    const value = patch[key];
    if (value === undefined) continue;
    if (Object.is(next[key], value)) continue;
    Object.assign(next, { [key]: value });
    changed = true;
  }
  if (!changed) return;
  writeWithDerived(domainStore.getState(), next);
}

export function setBotStatusOverrides(
  next: Update<Record<string, AgentExecStatus>>,
): void {
  const value = isUpdate(next) ? next(rawBotStatuses) : next;
  if (sameRecord(rawBotStatuses, value)) return;
  rawBotStatuses = value;
  publishDerived();
}

/** Recompute derived domain fields and presentation from the current snapshots. */
export function publishDerived(): void {
  writeWithDerived(domainStore.getState(), chromeStore.getState());
}

function writeWithDerived(domain: DomainState, chrome: ChromeState): void {
  const chromeBefore = chromeStore.getState();
  const derived = computeDerived(domain, chrome);
  domainStore.sync({ ...domain, ...derived.domain });
  const domainLatest = domainStore.getState();
  const chromeNow = chromeStore.getState();
  // A listener may have switched workspace while domain synced. Keep that.
  // Otherwise write the chrome snapshot this call was given (still not stored).
  const chromeBase = chromeNow === chromeBefore ? chrome : chromeNow;
  const settled = computeDerived(domainLatest, chromeBase);
  domainStore.sync({ ...domainLatest, ...settled.domain });
  chromeStore.sync({ ...chromeBase, presentation: settled.presentation });
}

function computeDerived(
  domain: DomainState,
  chrome: ChromeState,
): { domain: Partial<DomainState>; presentation: PresentationState } {
  const distinct = rematchSpecialistColors(domain.bots, domain.mainBotId);
  const bots = sameBots(domain.bots, distinct) ? domain.bots : distinct;
  const split = splitMainAndSubBots(bots, domain.mainBotId);
  const subBots = sameBots(domain.subBots, split.subs) ? domain.subBots : split.subs;
  const navigatorAgent = domain.executors.find((agent) => agent.id === NAVIGATOR_ID) ?? null;
  const callActive = !!(
    domain.call && !["TERMINATED", "FAILED"].includes(domain.call.state)
  );
  const browserHostActive = domain.browserTabs.length > 0;
  const browserVisible = browserHostActive && chrome.workspace.type === "browser";
  const commandTargetBotId =
    chrome.workspace.type === "agent" ? chrome.workspace.botId : domain.mainBotId;
  const browserAgentStatus: AgentExecStatus =
    navigatorAgent?.status === "running" || navigatorAgent?.status === "waiting"
      ? navigatorAgent.status
      : "idle";
  const resolved = resolveBotStatuses(domain, bots, navigatorAgent);
  const botStatuses = sameRecord(domain.botStatuses, resolved) ? domain.botStatuses : resolved;
  const callTerminal = !callActive && !!domain.terminalCall;
  const presentation = nextPresentation({
    current: chrome.presentation,
    callActive,
    callTerminal,
    listening: domain.listening,
    browserVisible,
    dismissPostCall: false,
  });
  return {
    domain: {
      bots,
      mainBot: split.main,
      subBots,
      navigatorAgent,
      callActive,
      browserHostActive,
      browserVisible,
      commandTargetBotId,
      browserAgentStatus,
      botStatuses,
    },
    presentation,
  };
}

function resolveBotStatuses(
  domain: DomainState,
  bots: OpenBotBotSummary[],
  navigatorAgent: DomainState["navigatorAgent"],
): Record<string, AgentExecStatus> {
  const next: Record<string, AgentExecStatus> = { ...rawBotStatuses };
  const navigatorBusy =
    navigatorAgent?.status === "running" || navigatorAgent?.status === "waiting";
  for (const bot of bots) {
    if (navigatorBusy && bot.id === domain.mainBotId) {
      next[bot.id] = "idle";
      continue;
    }
    if (!next[bot.id]) {
      next[bot.id] = statusFromAgentUI(
        domain.agentState,
        domain.busy && (domain.activeTurnBotId === bot.id || domain.activeBotId === bot.id),
        domain.activeTurnId,
        bot.id,
        domain.activeTurnBotId,
      );
    }
  }
  for (const exec of domain.executors) {
    next[exec.id] = exec.status;
  }
  return next;
}

function sameBots(a: OpenBotBotSummary[], b: OpenBotBotSummary[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameRecord(
  a: Record<string, AgentExecStatus>,
  b: Record<string, AgentExecStatus>,
): boolean {
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  for (const key of aKeys) {
    if (!Object.is(a[key], b[key])) return false;
  }
  return true;
}

publishDerived();
