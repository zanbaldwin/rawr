import type { Work } from "../../lib/catalogue/work";
import { formatBytes, formatLongDay, formatMoment } from "../../lib/wording";
import { Time } from "../time";

/** The archive's own record of the work. */
export function ArchiveRecord({ work }: { work: Work }) {
    return (
        <section aria-label="Record">
            <h4>Record</h4>
            <dl>
                <dt>AO3 work</dt>
                <dd>
                    <data value={work.id}>{work.id}</data>
                </dd>
                <dt>Best version</dt>
                <dd>
                    <code>{work.hash}</code> <small>{formatBytes(work.bytes)}</small>
                </dd>
                <dt>Language</dt>
                <dd>{work.language}</dd>
                <dt>Published</dt>
                <dd>
                    <Time day={work.published}>{formatLongDay(work.published)}</Time>
                </dd>
                <dt>Updated</dt>
                <dd>
                    <Time day={work.updated}>{formatLongDay(work.updated)}</Time>
                </dd>
                <dt>Added</dt>
                <dd>
                    <time dateTime={new Date(work.added * 1000).toISOString()}>{formatMoment(work.added)}</time>
                </dd>
            </dl>
        </section>
    );
}
