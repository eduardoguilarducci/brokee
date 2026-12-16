import { useRef, useSyncExternalStore } from "react";

export type Listener = () => void;

export type SelectableStore<T extends object> = {
  getState: () => T;
  /** Merge keys that actually changed (Object.is); notify only when something differs. */
  sync: (patch: Partial<T>) => void;
  /** Replace the whole snapshot when many fields move together. */
  replace: (next: T) => void;
  subscribe: (listener: Listener) => () => void;
};

export function createSelectableStore<T extends object>(
  initial: T,
): SelectableStore<T> {
  let state = initial;
  const listeners = new Set<Listener>();

  function emit(): void {
    for (const listener of listeners) listener();
  }

  return {
    getState: () => state,
    sync(patch) {
      let next: T | null = null;
      for (const key of Object.keys(patch) as Array<keyof T>) {
        const value = patch[key];
        if (value === undefined) continue;
        if (Object.is(state[key], value)) continue;
        if (!next) next = { ...state };
        next[key] = value as T[keyof T];
      }
      if (!next) return;
      state = next;
      emit();
    },
    replace(next) {
      let changed = false;
      for (const key of Object.keys(next) as Array<keyof T>) {
        if (!Object.is(state[key], next[key])) {
          changed = true;
          break;
        }
      }
      if (!changed) {
        for (const key of Object.keys(state) as Array<keyof T>) {
          if (!(key in next)) {
            changed = true;
            break;
          }
        }
      }
      if (!changed) return;
      state = next;
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Subscribe to a slice. getSnapshot caches the last selected value so React
 * does not loop when the selector returns an equal primitive/reference.
 */
export function useSelectableStore<T extends object, S>(
  store: SelectableStore<T>,
  selector: (state: T) => S,
  isEqual: (a: S, b: S) => boolean = Object.is,
): S {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const equalRef = useRef(isEqual);
  equalRef.current = isEqual;
  const sliceRef = useRef<S | undefined>(undefined);

  return useSyncExternalStore(
    store.subscribe,
    () => {
      const next = selectorRef.current(store.getState());
      if (sliceRef.current !== undefined && equalRef.current(sliceRef.current, next)) {
        return sliceRef.current;
      }
      sliceRef.current = next;
      return next;
    },
    () => selectorRef.current(store.getState()),
  );
}
