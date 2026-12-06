import { Fragment } from "react";
import type { Work } from "../../lib/catalogue/work";
import { splitWarnings } from "../../lib/catalogue/work";
import type { Status } from "../../lib/catalogue/work-states";
import type { Day } from "../../lib/days";
import { assertNever } from "../../lib/result";
import type { WorkRead } from "../../lib/sync/reads";
import {
    authorName,
    formatChapters,
    formatDaysAgo,
    formatGap,
    formatLongDay,
    formatNumber,
    formatReadingTime,
    ratingWord,
    shortFandoms,
} from "../../lib/wording";
import { Few } from "../catalogue/few";
import { Highlight } from "../highlight";
import { Icon } from "../icon";
import { Time } from "../time";

interface Props {
    work: Work;
    terms: readonly string[];
    reads: readonly WorkRead[];
    today: Day;
    /** An author's name searches the catalogue for their works. */
    onSearch: (text: string) => void;
}

const STATUS_STAMPS: Readonly<Record<Status, string>> = {
    complete: "Complete",
    progress: "In progress",
    stale: "Stale WIP",
};

/** What the work is, its stamps, the facts that decide, and the estimate of a newer chapter. */
export function EntryHeading({ work, terms, reads, today, onSearch }: Props) {
    const { status, read, cadence } = work.state;
    const last = reads.at(-1)?.day ?? null;
    return (
        <>
            <hgroup>
                <h3>
                    <cite>
                        <Highlight text={work.title} terms={terms} />
                    </cite>
                </h3>
                <p>
                    by{" "}
                    {work.authors.length > 0
                        ? work.authors.map((author, index) => (
                              <Fragment key={author.u}>
                                  {index > 0 && ", "}
                                  <button
                                      type="button"
                                      title="Search for this author"
                                      onClick={() => onSearch(author.u)}
                                  >
                                      <Highlight text={authorName(author)} terms={terms} />
                                  </button>
                              </Fragment>
                          ))
                        : "Anonymous"}
                </p>
                <p>
                    <Few names={shortFandoms(work.fandoms)} limit={3} separator=" + " terms={terms} />
                </p>
            </hgroup>
            <p>
                {work.rating && (
                    <mark data-rating={work.rating.short} title={work.rating.label}>
                        {ratingWord(work.rating)}
                    </mark>
                )}
                <mark data-status={status}>{STATUS_STAMPS[status]}</mark>
                <EntryReadStamp read={read} />
                <Warnings work={work} />
            </p>
            <dl aria-label="Key facts">
                <dt>Words</dt>
                <dd>
                    <data value={work.words}>{formatNumber(work.words)}</data>
                    <small>{formatReadingTime(work.words)}</small>
                </dd>
                <dt>Chapters</dt>
                <dd>
                    <data value={work.chapters}>{formatChapters(work.chapters, work.chaptersTotal)}</data>
                    <small>
                        {work.complete
                            ? "complete"
                            : work.chaptersTotal !== null
                              ? `${formatNumber(work.chaptersTotal - work.chapters)} to come`
                              : "total unknown"}
                    </small>
                </dd>
                <dt>Updated</dt>
                <dd>
                    <Time day={work.updated} />
                    <small>{formatDaysAgo(work.updated, today)}</small>
                </dd>
                <dt>Read</dt>
                <dd>
                    {last === null ? (
                        <>
                            Never<small>not in the read log</small>
                        </>
                    ) : (
                        <>
                            <Time day={last} />
                            <small>
                                {reads.length === 1 ? "read once" : `read ${formatNumber(reads.length)} times`}
                                {read === "updated" ? ", new since" : ""}
                            </small>
                        </>
                    )}
                </dd>
            </dl>
            {cadence?.likely && (
                <p data-status="updated">
                    <mark data-status="updated">Estimate</mark>
                    <span>
                        The next chapter is likely out: it was due{" "}
                        <Time day={cadence.due}>{formatLongDay(cadence.due)}</Time>.
                    </span>
                    <small>
                        From the work’s own dates, about one chapter {formatGap(cadence.gap, false)}, and{" "}
                        {cadence.overdue > 1 ? `${cadence.overdue} such gaps` : "one such gap"} since the last update.
                        rawr does not ask AO3.
                    </small>
                </p>
            )}
        </>
    );
}

function EntryReadStamp({ read }: { read: Work["state"]["read"] }) {
    switch (read) {
        case "unread":
            return <mark data-status="unread">Unread</mark>;
        case "read":
            return <mark data-status="read">Read</mark>;
        case "updated":
            return <mark data-status="updated">New since read</mark>;
        default:
            return assertNever(read);
    }
}

/** The real warnings first, in red; the creator's choice not to warn, or that none apply, quietly. */
function Warnings({ work }: { work: Work }) {
    const { real, notWarned, none } = splitWarnings(work.warnings);
    if (real.length === 0) {
        const quiet = notWarned ?? none;
        return quiet && <small>{quiet.label}</small>;
    }
    return (
        <>
            {real.map((warning) => (
                <small key={warning.short} data-kind="warning">
                    <Icon name="bang" />
                    {warning.label}
                </small>
            ))}
            {notWarned && <small>{notWarned.label}</small>}
        </>
    );
}
