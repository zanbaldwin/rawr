import type { CSSProperties } from "react";
import type { Work } from "../../lib/catalogue/work";
import { splitWarnings, tagNames } from "../../lib/catalogue/work";
import type { Day } from "../../lib/days";
import { dayOfSeconds } from "../../lib/days";
import type { CompareRow, Mark } from "../../lib/queue/compare";
import { COMPARE_ROWS, compareCandidates, TOP_TAGS } from "../../lib/queue/compare";
import { assertNever } from "../../lib/result";
import type { ReadSummary } from "../../lib/sync/reads";
import {
    describeCadence,
    formatBytes,
    formatChapters,
    formatDaysAgo,
    formatNumber,
    formatReadingTime,
    plural,
    ratingWord,
    shortFandoms,
    WORDS_A_MINUTE,
    warningWord,
} from "../../lib/wording";
import { useApp } from "../app-context";
import { STATUS_WORDS } from "../catalogue/card";
import { Few } from "../catalogue/few";
import { GetWork } from "../entry/get-work";
import { Icon } from "../icon";
import { shareStyle } from "../share";
import { Time } from "../time";
import { useStore } from "../use-store";
import { Byline } from "./byline";
import type { QueueCommands } from "./queue-view";
import { chooseId, titleId } from "./queue-view";
import { useDragOrder } from "./use-drag-order";

const ROWS: Readonly<Record<CompareRow, { label: string; note?: string }>> = {
    fandom: { label: "Fandom" },
    relationships: { label: "Relationships" },
    length: { label: "Length", note: `reading time at ${WORDS_A_MINUTE} words a minute` },
    status: { label: "Status" },
    updated: { label: "Last updated" },
    read: { label: "Read" },
    rating: { label: "Rating" },
    warnings: { label: "Warnings" },
    tags: { label: "Top tags" },
    summary: { label: "Summary" },
    versions: { label: "Versions" },
};

const MARK_WORDS: Readonly<Record<Mark, string>> = {
    longest: "Longest",
    shortest: "Shortest",
    "only-wip": "Only WIP",
    "only-complete": "Only complete",
    "most-recent": "Most recent",
    "only-unread": "Only unread",
};

/** Past this many, the columns no longer fit and scroll sideways. */
const FITTING = 6;

interface Props {
    candidates: readonly Work[];
    chosen: number | null;
    today: Day;
    exporting: boolean;
    commands: QueueCommands;
}

/** One column per candidate, the facts in aligned rows. The names stay at the top and the two ways to get a work at
 * the foot, so that both are in reach from any row. */
export function Comparison({ candidates, chosen, today, exporting, commands }: Props) {
    const { reads } = useApp();
    const { byWork } = useStore(reads.readsStore);
    const handlesOf = useDragOrder("x", commands.moveTo);
    const { marks, same, most } = compareCandidates(candidates);
    const count = candidates.length;
    const stateOf = (work: Work) => (chosen === work.id ? "chosen" : undefined);
    const howTo =
        count > FITTING
            ? `${count} candidates: scroll sideways, or use the line-up`
            : count > 1
              ? "Drag a column or use the arrows to reorder"
              : "Add another work to compare";
    return (
        <table style={{ "--cols": count } as CSSProperties}>
            <caption>The candidates side by side. {howTo}.</caption>
            <colgroup>
                <col />
            </colgroup>
            {/* The head has three rows so that only the title and the byline are a column's header: a screen reader
                says them before each fact, and not the place and the buttons too. */}
            <thead>
                <tr>
                    <td rowSpan={3} aria-hidden="true">
                        {howTo}
                    </td>
                    {candidates.map((work, index) => (
                        <td key={work.id} {...handlesOf(work.id)} data-state={stateOf(work)}>
                            <p>
                                <data value={index + 1}>{index + 1}</data>
                                <button
                                    type="button"
                                    aria-label={`Move ${work.title} left`}
                                    title="Move left"
                                    disabled={index === 0}
                                    onClick={(event) => commands.step(work, -1, event.currentTarget, "compare")}
                                >
                                    <Icon name="left" />
                                </button>
                                <button
                                    type="button"
                                    aria-label={`Move ${work.title} right`}
                                    title="Move right"
                                    disabled={index === count - 1}
                                    onClick={(event) => commands.step(work, 1, event.currentTarget, "compare")}
                                >
                                    <Icon name="left" />
                                </button>
                                <button
                                    type="button"
                                    aria-label={`Remove ${work.title} from the queue`}
                                    title="Remove from the queue"
                                    onClick={() => commands.remove(work, "compare")}
                                >
                                    <Icon name="x" />
                                </button>
                            </p>
                        </td>
                    ))}
                </tr>
                <tr>
                    {candidates.map((work) => (
                        <th key={work.id} scope="col" {...handlesOf(work.id)} data-state={stateOf(work)}>
                            <button
                                type="button"
                                id={titleId("compare", work.id)}
                                title="Open the entry"
                                onClick={() => commands.open(work.id)}
                            >
                                <cite>{work.title}</cite>
                            </button>
                            <p>
                                <Byline work={work} />
                            </p>
                        </th>
                    ))}
                </tr>
                <tr>
                    {candidates.map((work) => (
                        <td key={work.id} {...handlesOf(work.id)} data-state={stateOf(work)}>
                            <menu>
                                <li>
                                    <button
                                        type="button"
                                        id={chooseId(work.id)}
                                        aria-pressed={chosen === work.id}
                                        onClick={() => commands.choose(work)}
                                    >
                                        <Icon name="check" />
                                        <span>{chosen === work.id ? "Chosen" : "Choose this one"}</span>
                                    </button>
                                </li>
                            </menu>
                        </td>
                    ))}
                </tr>
            </thead>
            <tbody>
                {COMPARE_ROWS.map((row) => {
                    const { label, note } = ROWS[row];
                    const alike = same.has(row);
                    return (
                        <tr key={row} data-same={alike || undefined}>
                            <th scope="row">
                                {label}
                                {alike ? <small>same for all</small> : note && <small>{note}</small>}
                            </th>
                            {candidates.map((work, index) => {
                                const mark = marks[index]![row];
                                return (
                                    <td key={work.id} data-state={stateOf(work)}>
                                        {mark && <strong>{MARK_WORDS[mark]}</strong>}
                                        <Fact
                                            row={row}
                                            work={work}
                                            most={count > 1 ? most : null}
                                            today={today}
                                            reads={byWork.get(work.id)}
                                        />
                                    </td>
                                );
                            })}
                        </tr>
                    );
                })}
            </tbody>
            <tfoot>
                <tr>
                    <th scope="row">Get it</th>
                    {candidates.map((work) => (
                        <td key={work.id} data-state={stateOf(work)}>
                            <menu aria-label={`Get ${work.title}`}>
                                <GetWork work={work} busy={exporting} onExport={() => commands.export(work)} short />
                            </menu>
                        </td>
                    ))}
                </tr>
            </tfoot>
        </table>
    );
}

interface FactProps {
    row: CompareRow;
    work: Work;
    /** The most words of any candidate, or `null` when there is nothing to draw the length against. */
    most: number | null;
    today: Day;
    reads: ReadSummary | undefined;
}

/** One candidate's fact in one row. */
function Fact({ row, work, most, today, reads }: FactProps) {
    switch (row) {
        case "fandom":
            return <Few names={shortFandoms(work.fandoms)} limit={3} separator=" + " terms={[]} />;
        case "relationships": {
            const names = tagNames(work, "relationship");
            return names.length > 0 ? <Slips names={names} kind="relationship" room={3} /> : <small>None (gen)</small>;
        }
        case "length":
            return (
                <>
                    <data value={work.words}>{formatNumber(work.words)}</data> words
                    <br />
                    <small>{formatReadingTime(work.words)}</small>
                    {most !== null && <span style={shareStyle(work.words, most)} />}
                </>
            );
        case "status": {
            const { status, cadence } = work.state;
            return (
                <>
                    <mark data-status={status}>{STATUS_WORDS[status]}</mark>
                    <br />
                    <data value={work.chapters}>
                        {work.complete
                            ? formatNumber(work.chapters)
                            : formatChapters(work.chapters, work.chaptersTotal)}
                    </data>{" "}
                    {work.complete && work.chapters === 1 ? "chapter" : "chapters"}
                    {cadence?.likely && (
                        <>
                            <br />
                            <small>likely updated: {describeCadence(cadence, today)}</small>
                        </>
                    )}
                </>
            );
        }
        case "updated":
            return (
                <>
                    <Time day={work.updated} />
                    <br />
                    <small>{formatDaysAgo(work.updated, today)}</small>
                </>
            );
        case "read":
            return <ReadFact work={work} reads={reads} />;
        case "rating":
            return (
                work.rating && (
                    <mark data-rating={work.rating.short} title={work.rating.label}>
                        {ratingWord(work.rating)}
                    </mark>
                )
            );
        case "warnings": {
            const { real, notWarned, none } = splitWarnings(work.warnings);
            if (real.length === 0) return <small>{(notWarned ?? none)?.label}</small>;
            return (
                <>
                    <Slips names={real.map(warningWord)} kind="warning" room={5} />
                    {notWarned && <small>and the creator chose not to warn for more</small>}
                </>
            );
        }
        case "tags": {
            const names = tagNames(work, "freeform");
            return names.length > 0 ? <Slips names={names} room={TOP_TAGS} /> : <small>None</small>;
        }
        case "summary":
            return <Summary work={work} />;
        case "versions":
            return (
                <>
                    <data value={work.versions}>{formatNumber(work.versions)}</data> · {formatBytes(work.bytes)}
                    {work.notice && (
                        <>
                            <br />
                            <mark data-status="notice">Notice?</mark>
                        </>
                    )}
                    <br />
                    <small>
                        last landed <Time day={dayOfSeconds(work.added)} />
                    </small>
                </>
            );
        default:
            return assertNever(row);
    }
}

function ReadFact({ work, reads }: { work: Work; reads: ReadSummary | undefined }) {
    const { read, lastRead } = work.state;
    if (read === "unread" || lastRead === null) return <mark data-status="unread">Unread</mark>;
    const times = reads ? reads.full + reads.updates : 0;
    return (
        <>
            {read === "updated" && (
                <>
                    <mark data-status="updated">New since read</mark>
                    <br />
                </>
            )}
            {times === 1 ? "Read once" : times > 1 ? `Read ${plural(times, "time")}` : "Read"}
            <br />
            <small>
                last <Time day={lastRead} />
            </small>
        </>
    );
}

function Summary({ work }: { work: Work }) {
    const { summaryHtml } = useApp();
    if (!work.summary) {
        return (
            <blockquote>
                <p>
                    <small>No summary.</small>
                </p>
            </blockquote>
        );
    }
    // biome-ignore lint/security/noDangerouslySetInnerHtml: the server stores summaries as sanitised XHTML (rawr-xhtml); showing them as HTML is the point.
    return <blockquote dangerouslySetInnerHTML={{ __html: summaryHtml(work.summary, []) }} />;
}

/** The first few names as slips, then how many more. */
function Slips({ names, kind, room }: { names: readonly string[]; kind?: "relationship" | "warning"; room: number }) {
    return (
        <ul>
            {names.slice(0, room).map((name) => (
                <li key={name} data-kind={kind}>
                    {name}
                </li>
            ))}
            {names.length > room && <li>+{names.length - room}</li>}
        </ul>
    );
}
