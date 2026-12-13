import { useApp } from "./app-context";

interface Props {
    /** `undefined` while the summary has not arrived. */
    summary: string | null | undefined;
    /** The search words to mark. */
    terms: readonly string[];
    label?: string;
}

/** A work's summary as the author wrote it, or a note that it has none or that it has not arrived. */
export function Summary({ summary, terms, label }: Props) {
    const { summaryHtml } = useApp();
    if (!summary) {
        return (
            <blockquote aria-label={label}>
                <p>
                    <small>{summary === undefined ? "The summary has not arrived yet." : "No summary."}</small>
                </p>
            </blockquote>
        );
    }
    return (
        <blockquote
            aria-label={label}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: the server stores summaries as sanitised XHTML (rawr-xhtml); showing them as HTML is the point.
            dangerouslySetInnerHTML={{ __html: summaryHtml(summary, terms) }}
        />
    );
}
