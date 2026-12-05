import { useReads } from "../hooks/useSync";
import type { Library } from "../lib/library/library";
import { formatChapters, formatWords } from "../lib/wording";

interface Props {
    library: Library;
    row: number;
}

function authorLine(library: Library, row: number): string {
    const { offsets, values } = library.authors;
    const parts: string[] = [];
    for (let cursor = offsets[row]!; cursor < offsets[row + 1]!; cursor++) {
        const author = library.dict.authors[values[cursor]!]!;
        parts.push(author.p ? `${author.p} (${author.u})` : author.u);
    }
    return parts.length > 0 ? parts.join(", ") : "Anonymous";
}

function fandomLine(library: Library, row: number): string {
    const { offsets, values } = library.fandoms;
    const parts: string[] = [];
    for (let cursor = offsets[row]!; cursor < offsets[row + 1]!; cursor++) {
        parts.push(library.dict.fandoms[values[cursor]!]!);
    }
    return parts.join(" · ");
}

export function WorkRow({ library, row }: Props) {
    const rating = library.enums.ratings.find((r) => r.code === library.rating[row])?.short ?? "?";
    const complete = library.complete[row] === 1;
    const read = useReads().byWork.get(library.id[row]!);
    return (
        <a href={`#/works/${library.id[row]}`}>
            <abbr data-rating={rating.toLowerCase()}>{rating}</abbr>
            <span>
                <strong>{library.title[row]}</strong>
                <span>{authorLine(library, row)}</span>
                <span>{fandomLine(library, row)}</span>
            </span>
            <span>
                <span>{formatWords(library.words[row]!)} words</span>
                <span>
                    {formatChapters(library.chapters[row]!, library.chaptersTotal[row]!)}
                    {complete ? " ✓" : ""}
                </span>
                {read && (
                    <span title={`Read ${read.full}× · ${read.updates} chapter updates`}>
                        read {read.full > 0 ? `${read.full}×` : ""}
                        {read.updates > 0 ? ` +${read.updates}` : ""}
                    </span>
                )}
            </span>
        </a>
    );
}
