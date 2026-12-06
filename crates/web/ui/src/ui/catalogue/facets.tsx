import type { Catalogue } from "../../lib/catalogue/catalogue";
import { FACET_KEYS } from "../../lib/catalogue/facets";
import type { CatalogueState, QueryResult } from "../../lib/catalogue/query";
import { clearAll, clearFilters, totalFilterCount } from "../../lib/catalogue/query";
import { plural } from "../../lib/wording";
import { Icon } from "../icon";
import { FacetGroup } from "./facet-group";
import type { Update } from "./use-catalogue-state";
import type { Fold } from "./use-facets-fold";

interface Props {
    catalogue: Catalogue;
    state: CatalogueState;
    result: QueryResult;
    fold: Fold;
    onFold: (fold: Fold) => void;
    onChange: Update;
}

/** The left sheet: every facet's values with their counts. Folded, a narrow rail. */
export function Facets({ catalogue, state, result, fold, onFold, onChange }: Props) {
    const active = totalFilterCount(state);
    const open = fold === "open";
    return (
        <aside id="facets" aria-labelledby="facets-title">
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the fold button is the way in for the keyboard; a press anywhere on the rail is a convenience for the pointer. */}
            <header onClick={open ? undefined : () => onFold("open")}>
                <button
                    type="button"
                    id="facets-close"
                    aria-label="Back to the results"
                    onClick={() => onFold("folded")}
                >
                    <Icon name="left" />
                    <span>Results</span>
                </button>
                <h2 id="facets-title">Filters</h2>
                <data value={active} hidden={active === 0}>
                    {active}
                </data>
                <button
                    className="quiet"
                    type="button"
                    id="facets-reset"
                    hidden={active === 0}
                    onClick={() => onChange(clearFilters)}
                >
                    Clear
                </button>
                <button
                    type="button"
                    id="facets-fold"
                    aria-expanded={open}
                    aria-controls="facets"
                    aria-keyshortcuts="f"
                    aria-label={open ? "Fold the filters" : "Unfold the filters"}
                    title={open ? "Fold the filters (F)" : "Unfold the filters (F)"}
                    onClick={(event) => {
                        event.stopPropagation();
                        onFold(open ? "folded" : "open");
                    }}
                >
                    <Icon name="left" />
                </button>
            </header>
            <p title="Each bar is the value’s share against the largest in its group.">
                <span>Tick to include.</span> <Icon name="minus" />{" "}
                <span>
                    or <kbd>Shift</kbd>-click leaves out.
                </span>
            </p>
            <form aria-label="Facets" onSubmit={(event) => event.preventDefault()}>
                {FACET_KEYS.map((key) => (
                    <FacetGroup
                        key={key}
                        facet={catalogue.facets[key]}
                        counts={result.counts[key]}
                        state={state}
                        today={catalogue.today}
                        onChange={onChange}
                    />
                ))}
            </form>
            <footer>
                <button className="primary" type="button" id="facets-done" onClick={() => onFold("folded")}>
                    Show {plural(result.rows.length, "work")}
                </button>
                <button className="quiet" type="button" id="facets-clear" onClick={() => onChange(clearAll)}>
                    Clear all
                </button>
            </footer>
        </aside>
    );
}
