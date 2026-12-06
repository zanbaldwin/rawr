import { useSyncExternalStore } from "react";
import type { Readable } from "../lib/store";

/** Reads a store into React, tear-free. */
export function useStore<T>(store: Readable<T>): T {
    return useSyncExternalStore(store.subscribe, store.get);
}
