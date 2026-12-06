import type { Catalogue } from "../../lib/catalogue/catalogue";
import type { CatalogueState, QueryResult, Sort } from "../../lib/catalogue/query";
import { isLanding, SORTS, totalFilterCount } from "../../lib/catalogue/query";
import { formatNumber, plural } from "../../lib/wording";
import { Icon } from "../icon";
import type { Update } from "./use-catalogue-state";
import type { Fold } from "./use-facets-fold";

const SORT_LABELS: Readonly<Record<Sort, string>> = {
    best: "Best match",
    added: "Recently added",
    updated: "Recently updated",
    "updated-old": "Oldest update first",
    words: "Longest first",
    "words-short": "Shortest first",
    title: "Title, A to Z",
};

interface Props {
    catalogue: Catalogue;
    state: CatalogueState;
    result: QueryResult;
    fold: Fold;
    onFold: (fold: Fold) => void;
    onChange: Update;
}

/** The count, the hidden works that match, and the sort. */
export function ResultsHeader({ catalogue, state, result, fold, onFold, onChange }: Props) {
    const landing = isLanding(state);
    const active = totalFilterCount(state);
    const total = catalogue.library.count;
    const searching = result.terms.length > 0;
    const hidden = result.hiddenMatched;
    return (
        <header>
            <button
                type="button"
                id="facets-open"
                aria-controls="facets"
                aria-expanded={fold === "open"}
                onClick={() => onFold("open")}
            >
                <Icon name="sliders" />
                <span>Filters</span>
                <data value={active} hidden={active === 0}>
                    {active}
                </data>
            </button>
            <h2 id="results-title">{landing ? "Card catalogue" : "Catalogue"}</h2>
            <output id="count" htmlFor="q" aria-live="polite">
                {landing ? (
                    <>
                        <data value={total}>{formatNumber(total)}</data> works in{" "}
                        {plural(catalogue.library.dict.fandoms.length, "drawer")}
                    </>
                ) : (
                    <>
                        <data value={result.rows.length}>{formatNumber(result.rows.length)}</data> of{" "}
                        {formatNumber(total)} works{searching ? ` for “${state.text.trim()}”` : ""}
                    </>
                )}
            </output>
            <button
                type="button"
                id="show-hidden"
                aria-pressed={state.showHidden}
                hidden={hidden === 0}
                title="Hidden works stay hidden until you close this tab"
                aria-label={`${plural(hidden, "hidden work")} here: ${state.showHidden ? "hide them again" : "show them"}`}
                onClick={() => onChange((current) => ({ ...current, showHidden: !current.showHidden }))}
            >
                <Icon name="eye" />
                <span>
                    <data value={hidden}>{formatNumber(hidden)}</data> hidden
                </span>
            </button>
            <label>
                Sort
                <select
                    id="sort"
                    value={state.sort === "best" && !searching ? "added" : state.sort}
                    onChange={(event) => {
                        const sort = SORTS.find((candidate) => candidate === event.target.value);
                        // Changing the order on the landing view shows the results it orders.
                        if (sort)
                            onChange((current) => ({
                                ...current,
                                sort,
                                page: 1,
                                browseAll: current.browseAll || isLanding(current),
                            }));
                    }}
                >
                    {SORTS.map((sort) => (
                        <option key={sort} value={sort} hidden={sort === "best" && !searching}>
                            {SORT_LABELS[sort]}
                        </option>
                    ))}
                </select>
            </label>
        </header>
    );
}
