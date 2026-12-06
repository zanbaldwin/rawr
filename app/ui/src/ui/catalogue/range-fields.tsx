import { useEffect, useEffectEvent, useState } from "react";
import type { RangeKind } from "../../lib/catalogue/facets";
import type { Range } from "../../lib/catalogue/query";
import { parseWordCount, rangeOf } from "../../lib/catalogue/query";
import type { Day } from "../../lib/days";
import { dayToIso, parseDay } from "../../lib/days";
import { assertNever } from "../../lib/result";

/** A change to the range, applied to the latest range when it runs. */
type RangeChange = (range: Range | null) => Range | null;

interface Props {
    /** The facet's name, for the date fields' labels. */
    label: string;
    kind: RangeKind;
    /** The facet has values too: the range is the other way to choose. */
    hasValues: boolean;
    range: Range | null;
    today: Day;
    onChange: (change: RangeChange) => void;
}

/** A range: typed words on Length, picked days on the date groups. The lower end is in, the upper end is not. */
export function RangeFields({ label, kind, hasValues, range, today, onChange }: Props) {
    switch (kind) {
        case "words":
            return <WordRange range={range} onChange={onChange} />;
        case "days":
            return (
                <DayRange
                    label={label}
                    legend={hasValues ? "Or between dates" : "Between dates"}
                    range={range}
                    today={today}
                    onChange={onChange}
                />
            );
        default:
            return assertNever(kind);
    }
}

function sameRange(a: Range | null, b: Range | null): boolean {
    return a?.from === b?.from && a?.to === b?.to;
}

function isBackwards(range: Range | null): boolean {
    return range?.from !== undefined && range.to !== undefined && range.from >= range.to;
}

/** A pause in typing this long applies the range. */
const TYPING_MS = 300;

interface Draft {
    from: string;
    to: string;
    /** Typed by the reader, not filled in from the range. */
    edited: boolean;
}

function draftOf(range: Range | null): Draft {
    return {
        from: range?.from === undefined ? "" : String(range.from),
        to: range?.to === undefined ? "" : String(range.to),
        edited: false,
    };
}

function parseDraft(draft: Draft): Range | null {
    return rangeOf(parseWordCount(draft.from), parseWordCount(draft.to));
}

function WordRange({ range, onChange }: { range: Range | null; onChange: (change: RangeChange) => void }) {
    const [draft, setDraft] = useState(() => draftOf(range));
    const typed = parseDraft(draft);
    // A range changed from elsewhere (a removed filter, back) shows in the fields, unless they already say it.
    const [shown, setShown] = useState(range);
    if (!sameRange(range, shown)) {
        setShown(range);
        if (!sameRange(range, typed)) setDraft(draftOf(range));
    }
    const apply = (next: Range | null) => {
        if (!sameRange(next, range)) onChange(() => next);
    };
    const applyLater = useEffectEvent(apply);
    // Each edit starts the pause again.
    useEffect(() => {
        if (!draft.edited) return;
        const timer = setTimeout(() => applyLater(parseDraft(draft)), TYPING_MS);
        return () => clearTimeout(timer);
    }, [draft]);

    return (
        <fieldset>
            <legend>Or a word range</legend>
            <label>
                <span>At least</span>
                <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    autoComplete="off"
                    aria-label="At least this many words"
                    value={draft.from}
                    onChange={(event) => setDraft({ ...draft, from: event.target.value, edited: true })}
                    onBlur={() => apply(typed)}
                />
            </label>
            <label>
                <span>Under</span>
                <input
                    type="text"
                    inputMode="numeric"
                    placeholder="any"
                    autoComplete="off"
                    aria-label="Under this many words"
                    aria-invalid={isBackwards(typed) || undefined}
                    value={draft.to}
                    onChange={(event) => setDraft({ ...draft, to: event.target.value, edited: true })}
                    onBlur={() => apply(typed)}
                />
            </label>
        </fieldset>
    );
}

interface DayRangeProps {
    label: string;
    legend: string;
    range: Range | null;
    today: Day;
    onChange: (change: RangeChange) => void;
}

const EARLIEST = "2000-01-01";

function DayRange({ label, legend, range, today, onChange }: DayRangeProps) {
    const end = (day: number | undefined) => (day === undefined ? "" : dayToIso(day));
    const change = (which: "from" | "to", text: string) => {
        const day = parseDay(text);
        onChange((current) =>
            rangeOf(which === "from" ? day : (current?.from ?? null), which === "to" ? day : (current?.to ?? null)),
        );
    };
    return (
        <fieldset>
            <legend>{legend}</legend>
            <label>
                <span>From</span>
                <input
                    type="date"
                    min={EARLIEST}
                    max={dayToIso(today)}
                    aria-label={`${label} from this day`}
                    value={end(range?.from)}
                    onChange={(event) => change("from", event.target.value)}
                />
            </label>
            <label>
                <span>Before</span>
                <input
                    type="date"
                    min={EARLIEST}
                    aria-label={`${label} before this day`}
                    aria-invalid={isBackwards(range) || undefined}
                    value={end(range?.to)}
                    onChange={(event) => change("to", event.target.value)}
                />
            </label>
        </fieldset>
    );
}
