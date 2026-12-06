import type { FacetKey } from "../lib/catalogue/facets";

/** Rating, status and read state carry the ink that they have on a card. */
export function inkOf(facet: FacetKey, key: string): { "data-rating"?: string; "data-status"?: string } {
    if (facet === "rating") return { "data-rating": key };
    if (facet === "status" || facet === "read") return { "data-status": key };
    return {};
}
