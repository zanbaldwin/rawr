import type { RefObject } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { setChoice, setText } from "../../lib/catalogue/query";
import type { Work } from "../../lib/catalogue/work";
import { readsOfWork } from "../../lib/sync/reads";
import { useApp } from "../app-context";
import type { Update } from "../catalogue/use-catalogue-state";
import { Summary } from "../summary";
import { useStore } from "../use-store";
import { EntryHeading } from "./entry-heading";
import { EntrySeries } from "./entry-series";
import { EntryTags } from "./entry-tags";
import { ReadHistory } from "./read-history";
import { ArchiveRecord } from "./record";
import { Versions } from "./versions";

interface Props {
    catalogue: Catalogue;
    work: Work;
    terms: readonly string[];
    article: RefObject<HTMLElement | null>;
    onOpen: (row: number) => void;
    onChange: Update;
}

/** The entry in the order of a choice: what it is, the facts that decide, the summary, the tags; then the
 * archive's own record of it. */
export function EntryBody({ catalogue, work, terms, article, onOpen, onChange }: Props) {
    const { reads } = useApp();
    const { log } = useStore(reads.readsStore);
    const workReads = readsOfWork(log, work.id);
    return (
        <article ref={article}>
            <EntryHeading
                work={work}
                terms={terms}
                reads={workReads}
                today={catalogue.today}
                onSearch={(text) => onChange((current) => setText(current, text))}
            />
            <Summary summary={work.summary} terms={terms} label="Summary" />
            <EntryTags
                work={work}
                terms={terms}
                onFilter={(facet, value) => onChange((current) => setChoice(current, facet, value, "include"))}
            />
            {work.series.map((part) => (
                <EntrySeries key={part.series} catalogue={catalogue} work={work} part={part} onOpen={onOpen} />
            ))}
            <ReadHistory reads={workReads} />
            <Versions work={work} />
            <ArchiveRecord work={work} />
        </article>
    );
}
