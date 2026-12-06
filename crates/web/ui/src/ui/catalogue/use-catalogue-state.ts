import { useMemo } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { catalogueHash, stateFromParams, workFromParams } from "../../lib/catalogue/catalogue-url";
import type { CatalogueState } from "../../lib/catalogue/query";
import type { RouteState } from "../../lib/route";
import { useApp } from "../app-context";
import { useStore } from "../use-store";

/** A change to the catalogue state, applied to the latest state when it runs. */
export type Change = (state: CatalogueState) => CatalogueState;

/** Writes a changed state to the address. The open entry stays unless `work` says otherwise. */
export type Update = (change: Change, options?: { work?: number | null; replace?: boolean }) => void;

export interface CatalogueAddress {
    state: CatalogueState;
    /** The work ID of the open entry. */
    work: number | null;
    update: Update;
}

/** The address's query without the open entry, as text. Another view's address holds no catalogue state. */
function stateKey({ route, params }: RouteState): string {
    const query = new URLSearchParams(route.name === "catalogue" ? params : undefined);
    query.delete("work");
    return query.toString();
}

/** The catalogue state and the open entry, as the address holds them. */
export function useCatalogueState(catalogue: Catalogue): CatalogueAddress {
    const { router } = useApp();
    const address = useStore(router.routeStore);
    const key = stateKey(address);
    // Kept by hand, keyed by the address without the entry (the compiler would key it on the whole address): opening
    // or walking entries keeps the same state object, so the query over the whole library does not run again.
    const state = useMemo(() => stateFromParams(new URLSearchParams(key), catalogue.facets), [key, catalogue]);
    const work = address.route.name === "catalogue" ? workFromParams(address.params) : null;
    // Reads the address when it runs, not when it rendered: commands from a render that a deferred query keeps
    // behind still change the latest state.
    const update: Update = (change, options = {}) => {
        const latest = router.routeStore.get();
        const current = stateFromParams(new URLSearchParams(stateKey(latest)), catalogue.facets);
        const open = latest.route.name === "catalogue" ? workFromParams(latest.params) : null;
        router.navigate(catalogueHash(change(current), options.work === undefined ? open : options.work), {
            replace: options.replace,
        });
    };
    return { state, work, update };
}
