import { FilterBar } from "../components/FilterBar";
import { VirtualList } from "../components/VirtualList";
import { useListQuery } from "../hooks/useListQuery";
import { useScrollRestore } from "../hooks/useScrollRestore";
import type { Library } from "../lib/library/library";
import { formatNumber } from "../lib/wording";

interface Props {
    library: Library;
    params: URLSearchParams;
}

export function ListScreen({ library, params }: Props) {
    const { query, rows, counts, stale } = useListQuery(library, params);
    useScrollRestore(`list:${params.toString()}`, true);
    return (
        <>
            <header>
                <FilterBar library={library} query={query} text={params.get("q") ?? ""} counts={counts} />
                <p>
                    {formatNumber(rows.length)} of {formatNumber(library.count)} works
                </p>
            </header>
            {rows.length === 0 ? (
                <p>Nothing matches those filters.</p>
            ) : (
                <VirtualList library={library} rows={rows} stale={stale} />
            )}
        </>
    );
}
