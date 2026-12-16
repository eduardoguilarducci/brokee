/**
 * HotUI composer draft — keystrokes update only subscribers (CommandInput),
 * not the Domain session hook / full App tree.
 */

import { useCallback, useSyncExternalStore } from "react";

type Listener = () => void;

let draft = "";
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function getComposerDraft(): string {
  return draft;
}

export function setComposerDraft(next: string): void {
  if (next === draft) return;
  draft = next;
  emit();
}

export function clearComposerDraft(): void {
  setComposerDraft("");
}

export function subscribeComposerDraft(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useComposerDraft(): [string, (value: string) => void] {
  const value = useSyncExternalStore(
    subscribeComposerDraft,
    getComposerDraft,
    getComposerDraft,
  );
  const setValue = useCallback((next: string) => {
    setComposerDraft(next);
  }, []);
  return [value, setValue];
}
