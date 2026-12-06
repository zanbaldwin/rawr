// A catalogue over synthetic works, for the catalogue's tests.

import type { Day } from "../days";
import { decode } from "../library/decode";
import type { SyntheticWork } from "../library/fixture";
import { indexWith } from "../library/fixture";
import type { ReadSummary } from "../sync/reads";
import type { Catalogue } from "./catalogue";
import { buildCatalogue, prepareLibrary } from "./catalogue";

/** 2024-10-04. */
export const TODAY: Day = 20_000;

/** Summaries in tests are plain text already. */
const plainText = (html: string) => html;

export function catalogueWith(
    works: readonly SyntheticWork[],
    reads: ReadonlyMap<number, ReadSummary> = new Map(),
    today: Day = TODAY,
): Catalogue {
    return buildCatalogue(prepareLibrary(decode(indexWith(works)), plainText), reads, today);
}

/** The value keys that `row` holds in a facet. */
export function heldKeys(catalogue: Catalogue, facet: keyof Catalogue["facets"], row: number): string[] {
    const { rows, values } = catalogue.facets[facet];
    return Array.from(rows.values.subarray(rows.offsets[row]!, rows.offsets[row + 1]!), (value) => values[value]!.key);
}
