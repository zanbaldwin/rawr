import type { FacetKey, FacetValue as Value } from "../../lib/catalogue/facets";
import type { Choice } from "../../lib/catalogue/query";
import { formatNumber, plural } from "../../lib/wording";
import { Icon } from "../icon";
import { shareStyle } from "../share";

interface Props {
    facet: FacetKey;
    value: Value;
    count: number;
    /** The largest count in the group, which the share bar measures against. */
    largest: number;
    choice: Choice | null;
    /** `leaveOut`: the small button, X or Shift, instead of a plain press. */
    onPress: (leaveOut: boolean) => void;
}

/** Rating, status and read state carry the ink that they have on a card. */
export function inkOf(facet: FacetKey, key: string): { "data-rating"?: string; "data-status"?: string } {
    if (facet === "rating") return { "data-rating": key };
    if (facet === "status" || facet === "read") return { "data-status": key };
    return {};
}

/** A value: the tick box, the name and the count, over a share bar. */
export function FacetValue({ facet, value, count, largest, choice, onPress }: Props) {
    const name = value.title ?? value.label;
    const said = choice === "include" ? ", included" : choice === "exclude" ? ", left out" : "";
    return (
        <li>
            <button
                type="button"
                data-state={choice ?? "off"}
                aria-pressed={choice === "include"}
                aria-keyshortcuts="x"
                aria-label={`${name}: ${plural(count, "work")}${said}`}
                title={name}
                style={shareStyle(count, largest)}
                onClick={(event) => onPress(event.shiftKey)}
                onKeyDown={(event) => {
                    if (event.key.toLowerCase() !== "x" || event.ctrlKey || event.metaKey || event.altKey) return;
                    event.preventDefault();
                    onPress(true);
                }}
            >
                <span {...inkOf(facet, value.key)}>{value.label}</span>
                <data value={count}>{formatNumber(count)}</data>
            </button>
            <button
                type="button"
                tabIndex={-1}
                aria-pressed={choice === "exclude"}
                aria-label={`Leave out ${name}`}
                title={`${choice === "exclude" ? "Stop leaving this out" : "Leave this out"} (X, or Shift-click)`}
                onClick={() => onPress(true)}
            >
                <Icon name="minus" />
            </button>
        </li>
    );
}
