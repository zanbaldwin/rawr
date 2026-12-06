import type { RefObject } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { PRESETS, presetOn, togglePreset } from "../../lib/catalogue/presets";
import type { CatalogueState } from "../../lib/catalogue/query";
import { formatNumber, plural } from "../../lib/wording";
import { PRESET_TEXT } from "./preset-text";
import type { Update } from "./use-catalogue-state";

interface Props {
    state: CatalogueState;
    /** By preset, in the order of `PRESETS`. */
    counts: readonly number[];
    onChange: Update;
}

/** Index divider tabs along the top of the results, each with how many works it shows on its own. */
export function QuickViews({ state, counts, onChange }: Props) {
    const nav = useRef<HTMLElement>(null);
    const more = useMoreToTheRight(nav);
    return (
        <nav id="presets" aria-labelledby="presets-title" data-more={more} ref={nav}>
            <h2 id="presets-title">Quick views</h2>
            <menu>
                {PRESETS.map((preset, index) => {
                    const text = PRESET_TEXT[preset.key];
                    const count = counts[index]!;
                    return (
                        <li key={preset.key}>
                            <button
                                type="button"
                                aria-pressed={presetOn(state, preset)}
                                aria-label={`${text.label}${text.estimate ? ", an estimate" : ""}: ${plural(count, "work")}`}
                                title={text.note}
                                onClick={() => onChange((current) => togglePreset(current, preset))}
                            >
                                <span>{text.tab ?? text.label}</span>
                                {text.estimate && <small>est.</small>}
                                <data value={count}>{formatNumber(count)}</data>
                            </button>
                        </li>
                    );
                })}
            </menu>
        </nav>
    );
}

/** Whether a row that scrolls sideways has more of itself out of sight to the right: its end then fades. */
function useMoreToTheRight(ref: RefObject<HTMLElement | null>): boolean {
    const [more, setMore] = useState(false);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const measure = () => setMore(element.scrollWidth - element.clientWidth - element.scrollLeft > 4);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        element.addEventListener("scroll", measure, { passive: true });
        return () => {
            observer.disconnect();
            element.removeEventListener("scroll", measure);
        };
    }, [ref]);
    return more;
}
