import { useState } from "react";
import type { FacetKey } from "../../lib/catalogue/facets";
import type { TagKind, Work } from "../../lib/catalogue/work";
import { formatNumber } from "../../lib/wording";
import { Highlight } from "../highlight";

/** A group shows this many tags, then a way to the rest; a group only two longer shows them all. */
const TAG_ROOM = 14;

interface Props {
    work: Work;
    terms: readonly string[];
    /** A tag shows the works that have it in the catalogue. */
    onFilter: (facet: FacetKey, value: string) => void;
}

const TAG_GROUPS: readonly { kind: TagKind; label: string }[] = [
    { kind: "relationship", label: "Relationships" },
    { kind: "character", label: "Characters" },
    { kind: "freeform", label: "Freeforms" },
];

export function EntryTags({ work, terms, onFilter }: Props) {
    return (
        <section aria-label="Tags">
            <TagGroup
                kind="fandom"
                label={work.fandoms.length > 1 ? "Fandoms" : "Fandom"}
                names={work.fandoms}
                terms={[]}
                onFilter={onFilter}
            />
            {TAG_GROUPS.map(({ kind, label }) => (
                <TagGroup
                    key={kind}
                    kind={kind}
                    label={label}
                    names={work.tags.filter((tag) => tag.kind === kind).map((tag) => tag.name)}
                    terms={terms}
                    onFilter={onFilter}
                />
            ))}
        </section>
    );
}

interface GroupProps {
    kind: "fandom" | TagKind;
    label: string;
    names: readonly string[];
    terms: readonly string[];
    onFilter: (facet: FacetKey, value: string) => void;
}

function TagGroup({ kind, label, names, terms, onFilter }: GroupProps) {
    const [all, setAll] = useState(false);
    if (names.length === 0) return null;
    const long = names.length > TAG_ROOM + 2;
    return (
        <>
            <h4>
                {label} <small>{formatNumber(names.length)}</small>
            </h4>
            <ul>
                {names.map((name, index) => (
                    <li key={name} data-kind={kind} hidden={long && !all && index >= TAG_ROOM}>
                        <button
                            type="button"
                            title="Show the works with this in the catalogue"
                            onClick={() => onFilter(kind, name)}
                        >
                            <Highlight text={name} terms={terms} />
                        </button>
                    </li>
                ))}
                {long && (
                    <li>
                        <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
                            {all ? "Show fewer" : `Show all ${formatNumber(names.length)}`}
                        </button>
                    </li>
                )}
            </ul>
        </>
    );
}
