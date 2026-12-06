import { useState } from "react";
import { formatNumber } from "../../lib/wording";

interface Props {
    head: string;
    /** By bin. */
    labels: readonly string[];
    matching: Uint32Array;
    library: Uint32Array;
    chosen: (bin: number) => boolean;
}

/** A chart as a table: per bin, the works with the other charts' choices and the works in the library. Filled only
 * while it is open. */
export function ChartTable({ head, labels, matching, library, chosen }: Props) {
    const [open, setOpen] = useState(false);
    return (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>Show as table</summary>
            {open && (
                <table>
                    <thead>
                        <tr>
                            <th scope="col">{head}</th>
                            <th scope="col">With the other choices</th>
                            <th scope="col">Library</th>
                        </tr>
                    </thead>
                    <tbody>
                        {labels.map((label, bin) => (
                            <tr key={label} data-state={chosen(bin) ? "chosen" : undefined}>
                                <th scope="row">
                                    {label}
                                    {chosen(bin) && (
                                        <>
                                            {" "}
                                            <small>chosen</small>
                                        </>
                                    )}
                                </th>
                                <td>{formatNumber(matching[bin]!)}</td>
                                <td>{formatNumber(library[bin]!)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </details>
    );
}
