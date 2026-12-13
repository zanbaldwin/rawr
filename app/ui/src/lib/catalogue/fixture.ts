// A catalogue over synthetic works, for the catalogue's tests.

import type { Day } from "../days";
import { decode } from "../library/decode";
import type { SyntheticWork } from "../library/fixture";
import { indexWith, summaryBucketsOf, syntheticSummaries } from "../library/fixture";
import type { Library } from "../library/library";
import type { ReadSummary } from "../sync/reads";
import type { SummaryBuckets } from "../sync/summaries";
import { storedBucket } from "../sync/summaries";
import type { Catalogue } from "./catalogue";
import { buildCatalogue, prepareLibrary, summariesOf } from "./catalogue";

/** 2024-10-04. */
export const TODAY: Day = 20_000;

/** Every summary bucket of these works, as the device keeps them. */
export function bucketsWith(works: readonly SyntheticWork[]): SummaryBuckets {
    return summaryBucketsOf(syntheticSummaries(works)).map(storedBucket);
}

export function catalogueWith(
    works: readonly SyntheticWork[],
    reads: ReadonlyMap<number, ReadSummary> = new Map(),
    today: Day = TODAY,
): Catalogue {
    return catalogueOf(decode(indexWith(works)), bucketsWith(works), reads, today);
}

/** A catalogue over a library decoded by the test itself. */
export function catalogueOf(
    library: Library,
    buckets: SummaryBuckets = [],
    reads: ReadonlyMap<number, ReadSummary> = new Map(),
    today: Day = TODAY,
): Catalogue {
    const prepared = prepareLibrary(library);
    return buildCatalogue(prepared, reads, today, summariesOf(prepared, buckets));
}

/** The value keys that `row` holds in a facet. */
export function heldKeys(catalogue: Catalogue, facet: keyof Catalogue["facets"], row: number): string[] {
    const { rows, values } = catalogue.facets[facet];
    return Array.from(rows.values.subarray(rows.offsets[row]!, rows.offsets[row + 1]!), (value) => values[value]!.key);
}
