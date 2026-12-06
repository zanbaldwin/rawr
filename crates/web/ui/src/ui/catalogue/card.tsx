import type { KeyboardEvent } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import type { Work } from "../../lib/catalogue/work";
import { cardSlips, readWork } from "../../lib/catalogue/work";
import type { Status } from "../../lib/catalogue/work-states";
import { assertNever } from "../../lib/result";
import {
    authorName,
    describeCadence,
    formatChapters,
    formatMonth,
    formatNumber,
    formatYear,
    ratingWord,
    shortFandoms,
} from "../../lib/wording";
import { useApp } from "../app-context";
import { Highlight } from "../highlight";
import { useSay } from "../said";
import { Time } from "../time";
import { Few } from "./few";
import { QueueButtons } from "./queue-buttons";
import { Slips } from "./slips";

interface Props {
    catalogue: Catalogue;
    row: number;
    terms: readonly string[];
    /** The address that opens the work's entry. */
    href: string;
    /** Its entry is open. */
    current: boolean;
    /** Its place in the queue, from 1, or 0. */
    place: number;
    hidden: boolean;
    /** Hidden works show in the results, so a card that is hidden stays. */
    showHidden: boolean;
}

/** An index card: the typed line of what decides a read, then the title, who and which fandom, the tags, the
 * summary on ruled lines, and consider and hide at its foot. */
export function Card({ catalogue, row, terms, href, current, place, hidden, showHidden }: Props) {
    const { session, summaryHtml } = useApp();
    const say = useSay();
    const work = readWork(catalogue, row);
    const { slips, rest } = cardSlips(work, terms);
    const cadence = work.state.cadence;

    const consider = () => (place > 0 ? session.remove(work.id) : session.consider(work.id));
    const hide = (from: Element) => {
        if (hidden) {
            session.unhide(work.id);
            return;
        }
        // The card leaves the results: the focus moves on to its neighbour.
        const item = from.closest("article")?.parentElement;
        const next = showHidden ? null : (item?.nextElementSibling ?? item?.previousElementSibling);
        const taken = session.hide(work.id);
        say(`Hidden: ${work.title}`, { label: "Undo", run: () => session.restore(taken) });
        next?.querySelector<HTMLElement>("h3 a")?.focus({ preventScroll: true });
    };
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key === "c") consider();
        else if (key === "h") hide(event.currentTarget);
        else return;
        event.preventDefault();
    };

    return (
        <li data-state={hidden ? "hidden" : undefined}>
            <article aria-labelledby={`t${work.id}`} data-queue={place > 0 ? place : undefined} onKeyDown={onKeyDown}>
                <header>
                    <p>
                        <Facts work={work} />
                    </p>
                    {work.rating && (
                        <mark data-rating={work.rating.short} title={work.rating.label}>
                            {ratingWord(work.rating)}
                        </mark>
                    )}
                </header>
                <h3 id={`t${work.id}`}>
                    <a href={href} aria-current={current ? "true" : undefined}>
                        <cite>
                            <Highlight text={work.title} terms={terms} />
                        </cite>
                    </a>
                </h3>
                <p>
                    <span>
                        by{" "}
                        {work.authors.length > 0 ? (
                            <Few names={work.authors.map(authorName)} limit={2} separator=", " terms={terms} />
                        ) : (
                            "Anonymous"
                        )}
                    </span>
                    <span>
                        <Few names={shortFandoms(work.fandoms)} limit={2} separator=" + " terms={terms} />
                    </span>
                </p>
                <Slips slips={slips} rest={rest} terms={terms} />
                {work.summary ? (
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: the server stores summaries as sanitised XHTML (rawr-xhtml); showing them as HTML is the point.
                    <blockquote dangerouslySetInnerHTML={{ __html: summaryHtml(work.summary, terms) }} />
                ) : (
                    <blockquote>
                        <p>
                            <small>No summary.</small>
                        </p>
                    </blockquote>
                )}
                {cadence?.likely && (
                    <p data-status="updated">
                        <strong>Likely updated since archived</strong> · {describeCadence(cadence, catalogue.today)}
                    </p>
                )}
                <footer>
                    <QueueButtons
                        on="card"
                        place={place}
                        hidden={hidden}
                        onConsider={consider}
                        onHide={(button) => hide(button)}
                    />
                    <CardReadStamp work={work} />
                </footer>
            </article>
        </li>
    );
}

export const STATUS_WORDS: Readonly<Record<Status, string>> = {
    complete: "Complete",
    progress: "WIP",
    stale: "Stale WIP",
};

/** The typed line, in the order of need: when it is too short, the last fact goes first. */
function Facts({ work }: { work: Work }) {
    const { status } = work.state;
    return (
        <>
            <strong data-status={status}>{STATUS_WORDS[status]}</strong>
            <span>
                <data value={work.words}>{formatNumber(work.words)}</data> {work.words === 1 ? "word" : "words"}
            </span>
            <span>
                <data value={work.chapters}>
                    {work.complete ? formatNumber(work.chapters) : formatChapters(work.chapters, work.chaptersTotal)}
                </data>{" "}
                ch
            </span>
            {status !== "complete" && (
                <span>
                    upd{" "}
                    <Time day={work.updated}>
                        {status === "stale" ? formatYear(work.updated) : formatMonth(work.updated)}
                    </Time>
                </span>
            )}
        </>
    );
}

function CardReadStamp({ work }: { work: Work }) {
    const { read, lastRead } = work.state;
    switch (read) {
        case "unread":
            return null;
        case "updated":
            return <mark data-status="updated">New since read</mark>;
        case "read":
            return (
                <mark data-status="read">
                    Read <Time day={lastRead!} />
                </mark>
            );
        default:
            return assertNever(read);
    }
}
