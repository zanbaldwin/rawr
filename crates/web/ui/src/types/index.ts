export type SortKey = "recent" | "title" | "words" | "updated";

/** A normalised list query. `-1` means "any". */
export interface Query {
    /** Lowercased needle; empty = no text filter. */
    q: string;
    /** Indices into `dict.fandoms`; empty = any. A work matches when it
     * belongs to ANY selected fandom (OR semantics). */
    fandoms: number[];
    /** Index into `dict.languages`. */
    language: number;
    /** 1 = complete only, 0 = incomplete only. */
    complete: number;
    /** 1 = read only, 0 = unread only. */
    read: number;
    sort: SortKey;
}

export const DEFAULT_QUERY: Query = { q: "", fandoms: [], language: -1, complete: -1, read: -1, sort: "recent" };
