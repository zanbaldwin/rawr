import type { ReactNode } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { formatNumber } from "../../lib/wording";
import { Drawers } from "./drawers";
import { KeyHints } from "./key-hints";

interface Props {
    catalogue: Catalogue;
    fandomCounts: Uint32Array;
    /** The cards of the most recently added works. */
    recent: ReactNode;
    onOpenDrawer: (fandom: string) => void;
    onBrowseAll: () => void;
}

/** With no search and no filter: the drawers, the newest works, and the way to all of them. */
export function Landing({ catalogue, fandomCounts, recent, onOpenDrawer, onBrowseAll }: Props) {
    return (
        <section id="drawers" aria-labelledby="drawers-title">
            <Drawers catalogue={catalogue} counts={fandomCounts} onOpen={onOpenDrawer} />
            <h3 id="recent-title">
                Recently added <small>the last works to land</small>
            </h3>
            <ol aria-labelledby="recent-title">{recent}</ol>
            <p>
                <button type="button" id="browse-all" onClick={onBrowseAll}>
                    Browse all {formatNumber(catalogue.library.count)} works
                </button>
            </p>
            <KeyHints id="drawer-keys" />
        </section>
    );
}
