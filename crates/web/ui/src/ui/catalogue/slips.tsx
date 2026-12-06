import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Slip } from "../../lib/catalogue/work";
import { assertNever } from "../../lib/result";
import { formatNumber, warningWord } from "../../lib/wording";
import { Highlight } from "../highlight";
import { Icon } from "../icon";

function keyOf(slip: Slip): string {
    return slip.kind === "warning" ? `warning:${slip.warning.short}` : `${slip.kind}:${slip.name}`;
}

/** One line of slips: as many as fit, then the count of the rest. It renders every slip once to measure them, then
 * again with those that fit; a change of width measures again. */
export function Slips({ slips, rest, terms }: { slips: readonly Slip[]; rest: number; terms: readonly string[] }) {
    const list = useRef<HTMLUListElement>(null);
    const measuredWidth = useRef<number | null>(null);
    const signature = slips.map(keyOf).join("\n");
    const [fit, setFit] = useState<{ signature: string; shown: number } | null>(null);
    const measured = fit?.signature === signature ? fit : null;

    useLayoutEffect(() => {
        const element = list.current;
        if (measured !== null || element === null) return;
        measuredWidth.current = element.clientWidth;
        setFit({ signature, shown: fitting(element, slips.length, rest) });
    });
    useEffect(() => {
        const element = list.current;
        if (element === null) return;
        const observer = new ResizeObserver(() => {
            if (element.clientWidth !== measuredWidth.current) setFit(null);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const shown = measured?.shown ?? slips.length;
    const more = rest + slips.length - shown;
    return (
        <ul aria-label="Warnings, series and key tags" ref={list}>
            {slips.slice(0, shown).map((slip) => (
                <SlipItem key={keyOf(slip)} slip={slip} terms={terms} />
            ))}
            {(measured === null || more > 0) && (
                <li data-kind="more" aria-label="and more tags">
                    +{formatNumber(measured === null ? rest + slips.length : more)}
                </li>
            )}
        </ul>
    );
}

/** How many slips fit on the first line with the count after them. Measured with every slip and the largest count
 * in place, so the count never pushes the last slip off the line. */
function fitting(list: HTMLUListElement, count: number, rest: number): number {
    const items = Array.from(list.children) as HTMLElement[];
    const counter = items.pop()!;
    const top = (items[0] ?? counter).offsetTop + 2;
    const onFirstLine = items.filter((item) => item.offsetTop <= top).length;
    if (onFirstLine === count && rest === 0) return count;
    const gap = Number.parseFloat(getComputedStyle(list).columnGap) || 0;
    const room = list.clientWidth - counter.offsetWidth - gap;
    let shown = onFirstLine;
    while (shown > 0) {
        const last = items[shown - 1]!;
        if (last.offsetLeft - list.offsetLeft + last.offsetWidth <= room) break;
        shown--;
    }
    return shown;
}

function SlipItem({ slip, terms }: { slip: Slip; terms: readonly string[] }) {
    switch (slip.kind) {
        case "warning":
            return (
                <li data-kind="warning" data-warning={slip.warning.short}>
                    {warningWord(slip.warning)}
                </li>
            );
        case "series":
            return (
                <li data-kind="series">
                    <Icon name="series" />
                    <Highlight text={slip.name} terms={terms} /> #{slip.position}
                </li>
            );
        case "relationship":
        case "character":
        case "freeform":
            return (
                <li data-kind={slip.kind}>
                    <Highlight text={slip.name} terms={terms} />
                </li>
            );
        default:
            return assertNever(slip);
    }
}
