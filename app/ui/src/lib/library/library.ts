// Hand-written in-memory types. `@rawr/types` is the wire format and
// Rust owns it; these are the decoded, typed-array-backed shapes that have
// no Rust counterpart.

import type { AuthorEntry } from "@rawr/types/AuthorEntry";
import type { EnumTables } from "@rawr/types/EnumTables";
import type { LanguageEntry } from "@rawr/types/LanguageEntry";
import type { SeriesEntry } from "@rawr/types/SeriesEntry";
import type { LibraryFields } from "../catalogue/search";

/** A work's summary is in bucket `id % SUMMARY_BUCKETS` (see `sync/summaries.ts`). */
export const SUMMARY_BUCKETS = 256;

/** Compressed sparse rows: row i's values are `values[offsets[i]..offsets[i+1]]`. */
export interface Csr {
    offsets: Uint32Array;
    values: Uint32Array;
}

/** Series memberships in CSR form with a parallel position array. */
export interface SeriesCsr {
    offsets: Uint32Array;
    series: Uint32Array;
    positions: Uint32Array;
}

/** Each work's other versions as (update day, chapters) points in CSR form,
 * oldest first, for estimating its release cadence. */
export interface HistoryCsr {
    offsets: Uint32Array;
    /** Days since epoch. */
    updated: Int32Array;
    chapters: Uint32Array;
}

/** The decoded library: struct-of-arrays over `count` works. */
export interface Library {
    /** Bumped whenever decode's output shape changes; a mismatch in the
     * IndexedDB cache means "refetch", which is the whole migration
     * strategy. */
    schema: number;
    snapshot: string;
    generatedAt: number;
    target: string;
    count: number;
    enums: EnumTables;
    dict: {
        authors: AuthorEntry[];
        /** Lowercased "username pseudonym" per author, for search. */
        authorsSearch: string[];
        fandoms: string[];
        languages: LanguageEntry[];
        series: SeriesEntry[];
        tags: string[];
        tagKinds: Uint8Array;
    };
    id: Uint32Array;
    /** crc32 short display id, 8-hex. */
    hash: string[];
    title: string[];
    titleLower: string[];
    authors: Csr;
    fandoms: Csr;
    tags: Csr;
    series: SeriesCsr;
    language: Uint16Array;
    rating: Uint8Array;
    /** Bitmask; see `enums.warnings`. */
    warnings: Uint8Array;
    words: Uint32Array;
    chapters: Uint16Array;
    /** -1 = "?" */
    chaptersTotal: Int32Array;
    complete: Uint8Array;
    /** Days since epoch. */
    published: Int32Array;
    /** Days since epoch. */
    updated: Int32Array;
    /** Unix seconds (fits f64 exactly). */
    added: Float64Array;
    versions: Uint16Array;
    bytes: Uint32Array;
    /** 1 = the library holds a newer version that looks like a deletion notice. */
    notice: Uint8Array;
    history: HistoryCsr;
    /** By summary bucket: the hash of its summaries. */
    summaryHashes: string[];
    /** Bytes in storage: every file as stored, and every version that has a file, decompressed. */
    storage: { compressed: number; decompressed: number };
    /** The search fields that the index alone gives, built once by `decode` and kept with the library in the cache,
     * so that a reload does not build them again. */
    searchFields: LibraryFields;
    /** Precomputed sort permutations; `title` is built lazily (collator
     * cost) and persisted once built. */
    perm: {
        recent: Uint32Array;
        words: Uint32Array;
        updated: Uint32Array;
        title?: Uint32Array;
    };
}
