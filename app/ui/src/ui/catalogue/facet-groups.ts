// How each facet's group starts and how long it is: UI choices, beside the core's facets.

import type { FacetKey } from "../../lib/catalogue/facets";

interface FacetGroup {
    /** Starts unfolded. */
    open: boolean;
    /** A long group shows this many of its largest values, then "Show all". 0: a short group that shows every value. */
    top: number;
    /** The label of a long group's filter box. */
    find?: string;
}

export const FACET_GROUPS: Readonly<Record<FacetKey, FacetGroup>> = {
    fandom: { open: true, top: 8, find: "Find a fandom" },
    length: { open: true, top: 0 },
    status: { open: true, top: 0 },
    read: { open: true, top: 0 },
    rating: { open: true, top: 0 },
    updated: { open: false, top: 0 },
    published: { open: false, top: 0 },
    added: { open: false, top: 0 },
    warning: { open: false, top: 0 },
    language: { open: false, top: 0 },
    relationship: { open: false, top: 8, find: "Find a relationship" },
    character: { open: false, top: 8, find: "Find a character" },
    freeform: { open: true, top: 10, find: "Find a freeform tag" },
    archive: { open: false, top: 0 },
    versions: { open: false, top: 0 },
};
