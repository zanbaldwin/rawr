import { queryToParams } from "../hooks/useListQuery";
import type { Library } from "../lib/library/library";
import { navigate } from "../lib/platform/router";
import { routeToHash } from "../lib/route";
import type { Query, SortKey } from "../types";
import { FandomSelect } from "./FandomSelect";

interface Props {
    library: Library;
    query: Query;
    /** Live (undeferred) text so the input never lags typing. */
    text: string;
    counts: Uint32Array;
}

/** Plain controls writing filter state into the URL hash. Edits use
 * replace so typing doesn't fill the history stack. */
export function FilterBar({ library, query, text, counts }: Props) {
    const apply = (next: Query, nextText?: string) => {
        const params = queryToParams(library, { ...next, q: (nextText ?? text).trim().toLowerCase() });
        if (nextText !== undefined && nextText.trim() !== "") params.set("q", nextText);
        navigate(routeToHash({ name: "list" }, params), { replace: true });
    };

    return (
        <search>
            <input
                type="search"
                placeholder="Title or author…"
                value={text}
                onChange={(e) => apply(query, e.target.value)}
                aria-label="Search"
            />
            <FandomSelect
                library={library}
                selected={query.fandoms}
                counts={counts}
                onChange={(fandoms) => apply({ ...query, fandoms })}
            />
            <select
                value={query.language}
                onChange={(e) => apply({ ...query, language: Number(e.target.value) })}
                aria-label="Language"
            >
                <option value={-1}>Any language</option>
                {library.dict.languages.map((language, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: replaced by the new UI
                    <option key={index} value={index}>
                        {language.name}
                    </option>
                ))}
            </select>
            <select
                value={query.complete}
                onChange={(e) => apply({ ...query, complete: Number(e.target.value) })}
                aria-label="Completion"
            >
                <option value={-1}>Any status</option>
                <option value={1}>Complete</option>
                <option value={0}>In progress</option>
            </select>
            <select
                value={query.read}
                onChange={(e) => apply({ ...query, read: Number(e.target.value) })}
                aria-label="Read status"
            >
                <option value={-1}>Read or unread</option>
                <option value={1}>Read</option>
                <option value={0}>Unread</option>
            </select>
            <select
                value={query.sort}
                onChange={(e) => apply({ ...query, sort: e.target.value as SortKey })}
                aria-label="Sort"
            >
                <option value="recent">Recently added</option>
                <option value="updated">Recently updated</option>
                <option value="words">Longest</option>
                <option value="title">Title</option>
            </select>
        </search>
    );
}
