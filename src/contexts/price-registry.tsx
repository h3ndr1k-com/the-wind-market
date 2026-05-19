"use client";

import React, {
  createContext,
  useContext,
  useRef,
  useSyncExternalStore,
  useCallback,
  useEffect,
} from "react";

/**
 * PriceRegistry — external store of spotId -> priceEur.
 * Used so parent components (DealsClient, RoiLeaderboard) can sort
 * on loaded flight prices without re-rendering every child on each
 * price load. RANK-01/02/05 enforcement for the bestPrice sort path.
 *
 * Architecture: useSyncExternalStore with per-spotId subscribers.
 * Subscribing to spot "FUE" does NOT re-render on "AGP" updates.
 */

type PriceValue = number | null; // number = resolved EUR, null = explicitly unavailable
type Snapshot = ReadonlyMap<string, PriceValue>;

interface Store {
  get: (spotId: string) => PriceValue | undefined;
  set: (spotId: string, value: PriceValue) => void;
  clear: (spotId: string) => void;
  snapshot: () => Snapshot;
  subscribe: (spotId: string | "__all__", cb: () => void) => () => void;
}

function createStore(): Store {
  const map = new Map<string, PriceValue>();
  const listeners = new Map<string, Set<() => void>>();
  let snapshotRef: Snapshot = new Map(map);

  const notify = (spotId: string) => {
    snapshotRef = new Map(map);
    listeners.get(spotId)?.forEach((cb) => cb());
    listeners.get("__all__")?.forEach((cb) => cb());
  };

  return {
    get: (spotId) => map.get(spotId),
    set: (spotId, value) => {
      if (map.get(spotId) === value) return;
      map.set(spotId, value);
      notify(spotId);
    },
    clear: (spotId) => {
      if (!map.has(spotId)) return;
      map.delete(spotId);
      notify(spotId);
    },
    snapshot: () => snapshotRef,
    subscribe: (spotId, cb) => {
      let set = listeners.get(spotId);
      if (!set) {
        set = new Set();
        listeners.set(spotId, set);
      }
      set.add(cb);
      return () => {
        set!.delete(cb);
        if (set!.size === 0) listeners.delete(spotId);
      };
    },
  };
}

const PriceRegistryContext = createContext<Store | null>(null);

export function PriceRegistryProvider({ children }: { children: React.ReactNode }) {
  const storeRef = useRef<Store | null>(null);
  if (storeRef.current === null) storeRef.current = createStore();
  return (
    <PriceRegistryContext.Provider value={storeRef.current}>
      {children}
    </PriceRegistryContext.Provider>
  );
}

function useStore(): Store | null {
  return useContext(PriceRegistryContext);
}

/**
 * Subscribe to the full registry snapshot. Re-renders on ANY price change.
 * Use ONLY in parent sort components (DealsClient, RoiLeaderboard).
 */
export function usePriceRegistry(): Snapshot {
  const store = useStore();
  const subscribe = useCallback(
    (cb: () => void) => (store ? store.subscribe("__all__", cb) : () => {}),
    [store],
  );
  const getSnapshot = useCallback(
    () => (store ? store.snapshot() : (new Map() as Snapshot)),
    [store],
  );
  // SSR-safe: same snapshot on server (empty map)
  const getServerSnapshot = useCallback(
    () => (new Map() as Snapshot),
    [],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Subscribe to ONE spotId. Re-renders only on updates to that spotId.
 * Safe to use in every card.
 */
export function useSpotPrice(spotId: string): PriceValue | undefined {
  const store = useStore();
  const subscribe = useCallback(
    (cb: () => void) => (store ? store.subscribe(spotId, cb) : () => {}),
    [store, spotId],
  );
  const getSnapshot = useCallback(
    () => (store ? store.get(spotId) : undefined),
    [store, spotId],
  );
  const getServerSnapshot = useCallback(() => undefined, []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Register a price value for a spot. Pass null to mean 'unavailable'.
 * Pass undefined spotId (or call when provider absent) = no-op.
 * Cleans up on unmount.
 */
export function useRegisterPrice(spotId: string | undefined, value: PriceValue | undefined) {
  const store = useStore();
  useEffect(() => {
    if (!store || !spotId) return;
    if (value === undefined) return; // loading state — don't overwrite a prior value
    store.set(spotId, value);
    // No cleanup on unmount: the registry keeps the last known price so sort stays stable
    // if a card scrolls out. Provider unmount clears the whole store.
  }, [store, spotId, value]);
}
