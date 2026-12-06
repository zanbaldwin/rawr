import type { ReactNode } from "react";
import { useRef } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import type { CatalogueState, QueryResult } from "../../lib/catalogue/query";
import { NARROW } from "../breakpoints";
import { useMediaQuery } from "../use-media-query";
import { KeyHints } from "./key-hints";
import { NoMatch } from "./no-match";
import { Pager } from "./pager";
import type { Update } from "./use-catalogue-state";

interface Props {
    catalogue: Catalogue;
    state: CatalogueState;
    result: QueryResult;
    hidden: Uint8Array;
    /** The cards of this page. */
    cards: ReactNode;
    onChange: Update;
}

/** The matching works: one page of cards and the pager, or the ways out of an empty result. */
export function Hits({ catalogue, state, result, hidden, cards, onChange }: Props) {
    const section = useRef<HTMLElement>(null);
    const narrow = useMediaQuery(NARROW);
    const total = result.rows.length;
    return (
        <section id="hits" aria-label="Matching works" ref={section}>
            <ol>{cards}</ol>
            {total === 0 && (
                <NoMatch
                    catalogue={catalogue}
                    state={state}
                    hidden={hidden}
                    hiddenMatched={result.hiddenMatched}
                    onChange={onChange}
                />
            )}
            <Pager
                page={result.page}
                pages={result.pages}
                pageSize={state.pageSize}
                total={total}
                onPage={(turn) => {
                    onChange((current) => ({ ...current, page: turn(current.page) }));
                    // A new page starts at its top.
                    if (section.current) section.current.scrollTop = 0;
                    if (narrow) document.getElementById("results")?.scrollIntoView();
                }}
                onPageSize={(pageSize) => onChange((current) => ({ ...current, pageSize, page: 1 }))}
            />
            {total > 0 && <KeyHints id="keys" />}
        </section>
    );
}
