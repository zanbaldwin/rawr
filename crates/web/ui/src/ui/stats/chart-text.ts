import { LENGTH_BINS } from "../../lib/stats/charts";
import type { Span } from "../../lib/stats/selection";

const LAST_LENGTH = LENGTH_BINS.length - 1;

/** Where a length bin starts, short: "500", "5k". */
export function lengthEdge(bin: number): string {
    const words = LENGTH_BINS[bin]!;
    return words >= 1_000 ? `${words / 1_000}k` : String(words);
}

/** "Under 500 words", "1k to 2k words", "200k words and over". */
export function lengthBinText(bin: number): string {
    if (bin === 0) return `Under ${lengthEdge(1)} words`;
    if (bin === LAST_LENGTH) return `${lengthEdge(bin)} words and over`;
    return `${lengthEdge(bin)} to ${lengthEdge(bin + 1)} words`;
}

/** "5k–50k words", "Under 2k words", "100k words and over"; the ends as the bars say them. */
export function lengthSpanText({ first, last }: Span): string {
    if (first === 0 && last === LAST_LENGTH) return "Any length";
    if (first === 0) return `Under ${lengthEdge(last + 1)} words`;
    if (last === LAST_LENGTH) return `${lengthEdge(first)} words and over`;
    return `${lengthEdge(first)}–${lengthEdge(last + 1)} words`;
}
