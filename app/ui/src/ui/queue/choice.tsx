import type { Work } from "../../lib/catalogue/work";
import { formatNumber, formatReadingTime } from "../../lib/wording";
import { GetWork } from "../entry/get-work";
import { Byline } from "./byline";

interface Props {
    work: Work;
    exporting: boolean;
    onExport: () => void;
    onUndo: () => void;
}

/** The chosen candidate, with the two ways to get it. */
export function Choice({ work, exporting, onExport, onUndo }: Props) {
    return (
        <section id="choice" aria-label="Your choice">
            <mark data-status="pick">Next read</mark>
            <p>
                <cite>{work.title}</cite> <Byline work={work} /> ·{" "}
                <data value={work.words}>{formatNumber(work.words)}</data> words, {formatReadingTime(work.words)}
            </p>
            <menu aria-label="Get it">
                <GetWork work={work} busy={exporting} onExport={onExport} />
                <li>
                    <button className="quiet" type="button" onClick={onUndo}>
                        Undo the choice
                    </button>
                </li>
            </menu>
        </section>
    );
}
