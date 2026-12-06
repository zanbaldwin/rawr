import { Fragment } from "react";
import { Highlight } from "../highlight";

/** The first few names, then how many more: "Alice, Bob +3". */
export function Few({
    names,
    limit,
    separator,
    terms,
}: {
    names: readonly string[];
    limit: number;
    separator: string;
    terms: readonly string[];
}) {
    const rest = names.length - limit;
    return (
        <>
            {names.slice(0, limit).map((name, index) => (
                <Fragment key={name}>
                    {index > 0 && separator}
                    <Highlight text={name} terms={terms} />
                </Fragment>
            ))}
            {rest > 0 && ` +${rest}`}
        </>
    );
}
