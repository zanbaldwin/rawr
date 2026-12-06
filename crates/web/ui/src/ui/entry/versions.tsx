import type { Work } from "../../lib/catalogue/work";
import { dayOfSeconds } from "../../lib/days";
import { describeFailure, formatBytes, formatNumber } from "../../lib/wording";
import { Time } from "../time";
import { useWorkDetail } from "./use-work-detail";

/** The versions the library holds, newest first, from the server: the index has only their count. */
export function Versions({ work }: { work: Work }) {
    const detail = useWorkDetail(work.id);
    return (
        <section aria-label="Versions">
            <h4>
                Versions{" "}
                <small>
                    {formatNumber(work.versions)}, newest first{work.notice ? "; one may be a deletion notice" : ""}
                </small>
            </h4>
            {detail.kind === "ok" ? (
                <table>
                    <thead>
                        <tr>
                            <th scope="col">Version</th>
                            <th scope="col">Words</th>
                            <th scope="col">Ch.</th>
                            <th scope="col">Size</th>
                            <th scope="col">Extracted</th>
                        </tr>
                    </thead>
                    <tbody>
                        {[...detail.value.versions]
                            .sort((a, b) => b.extracted_at.localeCompare(a.extracted_at))
                            .map((version) => (
                                <tr key={version.content_hash}>
                                    <td>
                                        <code>{version.id}</code>
                                    </td>
                                    <td>{formatNumber(version.metadata.words)}</td>
                                    <td>{formatNumber(version.metadata.chapters.written)}</td>
                                    <td>{formatBytes(version.length)}</td>
                                    <td>
                                        <Time day={dayOfSeconds(Date.parse(version.extracted_at) / 1000)} />{" "}
                                        {version.is_best && <mark data-status="complete">Best</mark>}
                                    </td>
                                </tr>
                            ))}
                    </tbody>
                </table>
            ) : detail.kind === "loading" ? (
                <p>Asking the library server for the versions…</p>
            ) : (
                <p>The versions need the library server: {describeFailure(detail)}.</p>
            )}
        </section>
    );
}
