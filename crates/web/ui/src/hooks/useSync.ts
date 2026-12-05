import { reads, sync } from "../data/instance";
import type { Library } from "../lib/library/library";
import type { ReadsState } from "../lib/sync/reads";
import type { SyncState } from "../lib/sync/sync";
import { useStore } from "../ui/use-store";

export function useSyncState(): SyncState {
    return useStore(sync.syncStore);
}

export function useLibrary(): Library | null {
    return useStore(sync.libraryStore);
}

export function useReads(): ReadsState {
    return useStore(reads.readsStore);
}
