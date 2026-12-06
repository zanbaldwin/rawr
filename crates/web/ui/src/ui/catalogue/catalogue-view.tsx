import { useDeferredValue, useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { markRows } from "../../lib/catalogue/catalogue";
import { catalogueHash } from "../../lib/catalogue/catalogue-url";
import { PRESETS, presetCount } from "../../lib/catalogue/presets";
import type { CatalogueState } from "../../lib/catalogue/query";
import { isLanding, runQuery, setChoice, setText } from "../../lib/catalogue/query";
import { useApp } from "../app-context";
import { MEDIUM } from "../breakpoints";
import { Entry } from "../entry/entry";
import { useBodyState } from "../use-body-state";
import { useMediaQuery } from "../use-media-query";
import { useStore } from "../use-store";
import { AppliedFilters } from "./applied-filters";
import { Card } from "./card";
import { EstimateNote } from "./estimate-note";
import { Facets } from "./facets";
import { Hits } from "./hits";
import { Landing } from "./landing";
import { QuickViews } from "./quick-views";
import { ResultsHeader } from "./results-header";
import { useCatalogueKeys } from "./use-catalogue-keys";
import { useCatalogueState } from "./use-catalogue-state";
import { useFacetsFold } from "./use-facets-fold";

/** Cards on the landing view: the most recently added works. */
const LANDING_CARDS = 12;

function cardLinks(): HTMLAnchorElement[] {
    return Array.from(document.querySelectorAll<HTMLAnchorElement>("#results ol h3 a"));
}

/** The filters, the results and the entry drawer. */
export function CatalogueView({ catalogue }: { catalogue: Catalogue }) {
    const { session } = useApp();
    const { state: latest, work, update } = useCatalogueState(catalogue);
    const { queue, hidden: hiddenIds } = useStore(session.sessionStore);
    // Typing stays instant: everything below shows a state that follows a step behind the address, so a keystroke
    // renders only the search field.
    const state = useDeferredValue(latest);
    const hidden = markRows(catalogue, hiddenIds);
    // Kept by hand: left to the compiler, the query's memo would span the hooks below, and the compiler drops it.
    const result = useMemo(() => runQuery(catalogue, state, hidden), [catalogue, state, hidden]);
    const presetCounts = PRESETS.map((preset) => presetCount(catalogue, preset, hidden));
    const landing = isLanding(state);
    const rows = landing ? result.rows.subarray(0, LANDING_CARDS) : result.pageRows;
    /** The works J and K walk with an entry open: the landing's cards, or every result. */
    const walked = landing ? rows : result.rows;
    const entryRow = work === null ? null : (catalogue.rows.get(work) ?? null);
    const [fold, setFold] = useFacetsFold();
    const medium = useMediaQuery(MEDIUM);

    useBodyState("landing", String(landing));
    useBodyState("facets", fold);
    useBodyState("detail", entryRow === null ? "closed" : "open");
    const title = entryRow === null ? "Library: rawr" : `${catalogue.library.title[entryRow]}: rawr`;
    useEffect(() => {
        const before = document.title;
        document.title = title;
        return () => {
            document.title = before;
        };
    }, [title]);

    // A page turned by J or K puts the focus on the card at the edge it came from, once that page shows.
    const turnedTo = useRef<{ page: number; edge: "first" | "last" } | null>(null);
    useEffect(() => {
        if (turnedTo.current?.page !== result.page) return;
        const links = cardLinks();
        (turnedTo.current.edge === "first" ? links[0] : links.at(-1))?.focus();
        turnedTo.current = null;
    });

    /** Every result for a state: the rendered ones while the state and the hidden works are still the same. */
    const resultRows = (current: CatalogueState): Uint32Array => {
        const hiddenNow = session.sessionStore.get().hidden;
        if (hiddenNow === hiddenIds && catalogueHash(current, null) === catalogueHash(state, null)) return result.rows;
        return runQuery(catalogue, current, markRows(catalogue, hiddenNow)).rows;
    };
    /** Opens an entry on the page that holds it, as the results are when the change runs. */
    const openEntry = (row: number, replace: boolean) => {
        update(
            (current) => {
                if (isLanding(current)) return current;
                const at = resultRows(current).indexOf(row);
                return at < 0 ? current : { ...current, page: Math.floor(at / current.pageSize) + 1 };
            },
            { work: catalogue.library.id[row]!, replace },
        );
    };
    const stepEntry = (step: 1 | -1) => {
        const at = entryRow === null ? -1 : walked.indexOf(entryRow);
        const to = walked[at + step];
        if (at >= 0 && to !== undefined) openEntry(to, true);
    };
    const closeEntry = () => update((current) => current, { work: null });

    useCatalogueKeys({
        walk(step) {
            if (entryRow !== null) {
                stepEntry(step);
                return;
            }
            const links = cardLinks();
            const here = document.activeElement?.closest("#results article")?.querySelector("h3 a");
            const at = here ? links.indexOf(here as HTMLAnchorElement) : -1;
            const to = links[at < 0 ? 0 : at + step];
            if (to) {
                to.focus({ preventScroll: true });
                to.closest("article")?.scrollIntoView({ block: "nearest" });
                return;
            }
            const page = result.page + step;
            if (landing || page < 1 || page > result.pages) return;
            turnedTo.current = { page, edge: step > 0 ? "first" : "last" };
            update((current) => ({ ...current, page: current.page + step }));
        },
        toggleFilters() {
            if (entryRow !== null) return false;
            const opening = fold !== "open";
            flushSync(() => setFold(opening ? "open" : "folded"));
            if (opening) {
                const first = document.querySelector<HTMLElement>("#facets ul button");
                (first ?? document.getElementById("facets-fold"))?.focus();
            }
            return true;
        },
        escape(field) {
            if (entryRow !== null) {
                closeEntry();
                return true;
            }
            if (fold === "open" && medium) {
                flushSync(() => setFold("folded"));
                const back = document.getElementById("facets-fold");
                (back?.offsetParent ? back : document.getElementById("facets-open"))?.focus();
                return true;
            }
            if (latest.text !== "" && (field === null || field.id === "q")) {
                update((current) => setText(current, ""), { replace: true });
                return true;
            }
            return false;
        },
    });

    const cards = Array.from(rows, (row) => {
        const id = catalogue.library.id[row]!;
        return (
            <Card
                key={id}
                catalogue={catalogue}
                row={row}
                terms={result.terms}
                href={catalogueHash(state, id)}
                current={row === entryRow}
                place={queue.indexOf(id) + 1}
                hidden={hidden[row] === 1}
                showHidden={state.showHidden}
            />
        );
    });

    return (
        <>
            <Facets
                catalogue={catalogue}
                state={state}
                result={result}
                fold={fold}
                onFold={setFold}
                onChange={update}
            />
            <section id="results" aria-labelledby="results-title">
                <QuickViews state={state} counts={presetCounts} onChange={update} />
                <ResultsHeader
                    catalogue={catalogue}
                    state={state}
                    result={result}
                    fold={fold}
                    onFold={setFold}
                    onChange={update}
                />
                <AppliedFilters catalogue={catalogue} state={state} onChange={update} />
                <EstimateNote state={state} />
                {landing ? (
                    <Landing
                        catalogue={catalogue}
                        fandomCounts={result.counts.fandom}
                        recent={cards}
                        onOpenDrawer={(fandom) => update((current) => setChoice(current, "fandom", fandom, "include"))}
                        onBrowseAll={() => update((current) => ({ ...current, browseAll: true, page: 1 }))}
                    />
                ) : (
                    <Hits
                        catalogue={catalogue}
                        state={state}
                        result={result}
                        hidden={hidden}
                        cards={cards}
                        onChange={update}
                    />
                )}
            </section>
            <Entry
                catalogue={catalogue}
                row={entryRow}
                showHidden={state.showHidden}
                terms={result.terms}
                walked={walked}
                onOpen={openEntry}
                onStep={stepEntry}
                onClose={closeEntry}
                onChange={update}
            />
        </>
    );
}
