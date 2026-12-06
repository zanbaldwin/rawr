import type { ReactNode } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import type { CatalogueState } from "../../lib/catalogue/query";
import { clearAll, clearFacet, filterCount, setText, totalFilterCount, waysOut } from "../../lib/catalogue/query";
import { searchTerms } from "../../lib/catalogue/search";
import { plural } from "../../lib/wording";
import type { Change, Update } from "./use-catalogue-state";

interface Props {
    catalogue: Catalogue;
    state: CatalogueState;
    hidden: Uint8Array;
    hiddenMatched: number;
    onChange: Update;
}

interface WayOut {
    key: string;
    text: ReactNode;
    count: number;
    change: Change;
}

/** No work matches: say why, and offer each way out with how many works it would bring back. */
export function NoMatch({ catalogue, state, hidden, hiddenMatched, onChange }: Props) {
    const ways = waysOut(catalogue, state, hidden);
    const words = state.text.trim();
    const searching = searchTerms(words).length > 0;
    const filters = totalFilterCount(state);
    const options: WayOut[] = [];
    if (hiddenMatched > 0) {
        options.push({
            key: "hidden",
            text: (
                <>
                    Show the <strong>{plural(hiddenMatched, "hidden work")}</strong> that{" "}
                    {hiddenMatched === 1 ? "matches" : "match"}
                </>
            ),
            count: hiddenMatched,
            change: (current) => ({ ...current, showHidden: true }),
        });
    }
    if (ways.search !== null && ways.facets.length > 0) {
        options.push({
            key: "words",
            text: (
                <>
                    Drop the search for <strong>“{words}”</strong>
                </>
            ),
            count: ways.search,
            change: (current) => setText(current, ""),
        });
    }
    for (const { key, count } of ways.facets) {
        options.push({
            key,
            text: (
                <>
                    Drop the <strong>{catalogue.facets[key].label}</strong>{" "}
                    {filterCount(state, key) > 1 ? "filters" : "filter"}
                </>
            ),
            count,
            change: (current) => clearFacet(current, key),
        });
    }
    const open = options.filter((option) => option.count > 0).sort((a, b) => b.count - a.count);
    const what = [searching ? `the search for “${words}”` : "", filters > 0 ? plural(filters, "filter") : ""]
        .filter(Boolean)
        .join(" with ");
    const advice =
        open.length > 0
            ? " One change brings works back:"
            : options.length > 0
              ? " No single change brings works back."
              : " Check the spelling, or use fewer words: each word must start a word in the title, the author, the summary or a tag.";
    return (
        <section id="none" aria-labelledby="none-title">
            <h3 id="none-title">No work matches</h3>
            <p>
                No work in the library matches {what}.{advice}
            </p>
            {open.length > 0 && (
                <menu aria-label="Ways out">
                    {open.map((option) => (
                        <li key={option.key}>
                            <button type="button" onClick={() => onChange(option.change)}>
                                <span>{option.text}</span>
                                <data value={option.count}>{plural(option.count, "work")}</data>
                            </button>
                        </li>
                    ))}
                </menu>
            )}
            <p>
                <button type="button" onClick={() => onChange(clearAll)}>
                    Clear everything
                </button>
            </p>
        </section>
    );
}
