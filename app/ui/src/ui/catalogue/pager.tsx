import type { PageSize } from "../../lib/catalogue/query";
import { PAGE_SIZES } from "../../lib/catalogue/query";
import { formatNumber } from "../../lib/wording";
import { Icon } from "../icon";

interface Props {
    page: number;
    pages: number;
    pageSize: PageSize;
    total: number;
    /** Turns to a page worked out from the latest page when it runs. */
    onPage: (turn: (page: number) => number) => void;
    onPageSize: (size: PageSize) => void;
}

/** The first page, the last, and two either side of this one. */
function pageNumbers(page: number, pages: number): number[] {
    const numbers = new Set([1, page - 2, page - 1, page, page + 1, page + 2, pages]);
    return [...numbers].filter((number) => number >= 1 && number <= pages).sort((a, b) => a - b);
}

/** 25 or 50 cards to a page. A short result has no pager. */
export function Pager({ page, pages, pageSize, total, onPage, onPageSize }: Props) {
    const numbers = pageNumbers(page, pages);
    const first = (page - 1) * pageSize + 1;
    const last = Math.min(page * pageSize, total);
    return (
        <nav id="pager" aria-label="Pages" hidden={total <= PAGE_SIZES[0]}>
            <menu hidden={pages <= 1}>
                <li>
                    <button
                        type="button"
                        aria-label="Previous page"
                        disabled={page === 1}
                        onClick={() => onPage((latest) => latest - 1)}
                    >
                        <Icon name="left" />
                        <span>Previous</span>
                    </button>
                </li>
                {numbers.map((number, index) => [
                    number - (numbers[index - 1] ?? 0) > 1 && (
                        <li key={`gap-${number}`}>
                            <small aria-hidden="true">…</small>
                        </li>
                    ),
                    <li key={number}>
                        <button
                            type="button"
                            aria-current={number === page ? "page" : undefined}
                            aria-label={`Page ${number}`}
                            onClick={() => onPage(() => number)}
                        >
                            {number}
                        </button>
                    </li>,
                ])}
                <li>
                    <button
                        type="button"
                        aria-label="Next page"
                        disabled={page === pages}
                        onClick={() => onPage((latest) => latest + 1)}
                    >
                        <span>Next</span>
                        <Icon name="left" />
                    </button>
                </li>
            </menu>
            <p>
                cards <data value={first}>{formatNumber(first)}</data>–<data value={last}>{formatNumber(last)}</data> of{" "}
                <data value={total}>{formatNumber(total)}</data>
            </p>
            <label>
                Per page
                <select
                    id="per"
                    value={pageSize}
                    onChange={(event) => {
                        const size = PAGE_SIZES.find((candidate) => String(candidate) === event.target.value);
                        if (size) onPageSize(size);
                    }}
                >
                    {PAGE_SIZES.map((size) => (
                        <option key={size} value={size}>
                            {size}
                        </option>
                    ))}
                </select>
            </label>
        </nav>
    );
}
