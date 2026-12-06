import { useState } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { callMark, formatNumber, plural, shortFandom } from "../../lib/wording";
import { shareStyle } from "../share";

/** The largest fandoms get a drawer; the rest are under Fandom in the filters. */
const DRAWERS = 36;
/** Drawers shown before "Show all drawers". The style sheet folds the same number. */
const FOLDED = 12;

interface Props {
    catalogue: Catalogue;
    /** Works per fandom value. */
    counts: Uint32Array;
    onOpen: (fandom: string) => void;
}

/** The drawers of the catalogue cabinet: one per large fandom, each with a share bar against the largest. */
export function Drawers({ catalogue, counts, onOpen }: Props) {
    const [all, setAll] = useState(false);
    const { values } = catalogue.facets.fandom;
    const largest = Array.from(counts.keys())
        .filter((index) => counts[index]! > 0)
        .sort((a, b) => counts[b]! - counts[a]! || a - b)
        .slice(0, DRAWERS);
    const most = largest.length > 0 ? counts[largest[0]!]! : 0;
    const others = values.length - largest.length;
    return (
        <>
            <h3 id="drawers-title">
                Drawers <small>the largest fandoms; each bar against the largest</small>
            </h3>
            <menu id="drawer-list" aria-label="Fandom drawers">
                {largest.map((index) => {
                    const fandom = values[index]!;
                    const count = counts[index]!;
                    return (
                        <li key={fandom.key}>
                            <button
                                type="button"
                                aria-label={`Open the drawer: ${fandom.key}, ${plural(count, "work")}`}
                                style={shareStyle(count, most)}
                                onClick={() => onOpen(fandom.key)}
                            >
                                <span>
                                    <small>{callMark(fandom.key)}</small>
                                    {shortFandom(fandom.key)}
                                </span>
                                <data value={count}>{formatNumber(count)}</data>
                            </button>
                        </li>
                    );
                })}
            </menu>
            <p id="drawers-more" hidden={largest.length <= FOLDED}>
                <button
                    className="quiet"
                    type="button"
                    aria-expanded={all}
                    aria-controls="drawer-list"
                    onClick={() => setAll(!all)}
                >
                    {all
                        ? `Show only the ${FOLDED} largest`
                        : others > 0
                          ? `Show the ${largest.length} largest drawers`
                          : `Show all ${largest.length} drawers`}
                </button>
                {others > 0 && <small>The other {formatNumber(others)} fandoms are under Fandom in the filters.</small>}
            </p>
        </>
    );
}
