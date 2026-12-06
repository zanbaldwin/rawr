import type { WorkRead } from "../../lib/sync/reads";
import { formatLongDay, plural } from "../../lib/wording";
import { Time } from "../time";

export function ReadHistory({ reads }: { reads: readonly WorkRead[] }) {
    const last = reads.at(-1);
    const updates = reads.filter((read) => read.chapterUpdate).length;
    return (
        <section aria-label="Read history">
            <h4>
                Read history <small>{last ? plural(reads.length, "read") : "never read"}</small>
            </h4>
            {last ? (
                <>
                    <p>
                        <strong>{plural(reads.length - updates, "full read")}</strong>,{" "}
                        <strong>{plural(updates, "chapter-update read")}</strong>. Last read{" "}
                        <Time day={last.day}>{formatLongDay(last.day)}</Time>.
                    </p>
                    <ul>
                        {[...reads].reverse().map((read, index) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: a log can hold the same read twice, and it never reorders.
                            <li key={index}>
                                <Time day={read.day} />
                                <small>{read.chapterUpdate ? "chapter update" : "full read"}</small>
                            </li>
                        ))}
                    </ul>
                </>
            ) : (
                <p>Not in the read log yet.</p>
            )}
        </section>
    );
}
