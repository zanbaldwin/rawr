import type { Catalogue } from "../../lib/catalogue/catalogue";
import type { SeriesPart, Work } from "../../lib/catalogue/work";
import { seriesMembers } from "../../lib/catalogue/work";
import { plural } from "../../lib/wording";
import { Icon } from "../icon";

interface Props {
    catalogue: Catalogue;
    work: Work;
    part: SeriesPart;
    onOpen: (row: number) => void;
}

/** A series, part by part up to the last one held: the parts in the library open their entry. */
export function EntrySeries({ catalogue, work, part, onOpen }: Props) {
    const members = seriesMembers(catalogue, part.series);
    const byPosition = new Map(members.map((member) => [member.position, member.row]));
    const last = Math.max(part.position, ...members.map((member) => member.position));
    return (
        <section aria-label="Series">
            <h4>
                <Icon name="series" />
                {part.name}{" "}
                <small>
                    part {part.position}, {plural(members.length, "part")} held
                </small>
            </h4>
            <ol>
                {Array.from({ length: last }, (_, index) => index + 1).map((position) => {
                    const row = byPosition.get(position);
                    return (
                        <li key={position}>
                            {row === undefined ? (
                                <small>not in the library</small>
                            ) : (
                                <button
                                    type="button"
                                    aria-current={row === work.row ? "true" : undefined}
                                    onClick={() => onOpen(row)}
                                >
                                    <cite>{catalogue.library.title[row]}</cite>
                                </button>
                            )}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
