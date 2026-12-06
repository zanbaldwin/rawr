import { useApp } from "./app-context";

interface Props {
    summary: string | null;
    /** The search words to mark. */
    terms: readonly string[];
    label?: string;
}

/** A work's summary as the author wrote it, or a note that it has none. */
export function Summary({ summary, terms, label }: Props) {
    const { summaryHtml } = useApp();
    if (!summary) {
        return (
            <blockquote aria-label={label}>
                <p>
                    <small>No summary.</small>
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
