import type { RefObject } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** The chart marks that the tooltip names: bars, cells and rows whose label says what they count. */
const MARKS = "figure :is(ol, menu) > li > button[aria-label]";

interface Tip {
    text: string;
    /** The mark's box on the screen. */
    box: DOMRect;
}

/** One tooltip for the chart marks in `root`, on hover and on keyboard focus. It repeats the mark's label, which
 * the bar alone does not show. */
export function Tooltip({ root }: { root: RefObject<HTMLElement | null> }) {
    const tooltip = useRef<HTMLElement>(null);
    const [tip, setTip] = useState<Tip | null>(null);

    useEffect(() => {
        const element = root.current;
        if (!element) return;
        const markOf = (target: EventTarget | null) =>
            target instanceof Element ? target.closest<HTMLButtonElement>(MARKS) : null;
        const show = (mark: HTMLButtonElement) =>
            setTip({ text: mark.getAttribute("aria-label") ?? "", box: mark.getBoundingClientRect() });
        const hide = () => setTip(null);
        const over = (event: PointerEvent) => {
            const mark = markOf(event.target);
            if (mark) show(mark);
        };
        const out = (event: PointerEvent) => {
            const mark = markOf(event.target);
            if (mark && !(event.relatedTarget instanceof Node && mark.contains(event.relatedTarget))) hide();
        };
        const focus = (event: FocusEvent) => {
            const mark = markOf(event.target);
            if (mark?.matches(":focus-visible")) show(mark);
            else hide();
        };
        // Enter or Space on a focused mark changes the counts that its label states: read it again once they show.
        let frame = 0;
        const pressed = (event: MouseEvent) => {
            const mark = markOf(event.target);
            if (!mark?.matches(":focus-visible")) return;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                if (mark.isConnected && mark.matches(":focus-visible")) show(mark);
            });
        };
        element.addEventListener("pointerover", over);
        // A press changes the counts that the label states, and a drag across the bars moves away from it.
        element.addEventListener("pointerdown", hide);
        element.addEventListener("pointerout", out);
        element.addEventListener("focusin", focus);
        element.addEventListener("focusout", hide);
        element.addEventListener("click", pressed);
        element.addEventListener("scroll", hide, { passive: true });
        window.addEventListener("scroll", hide, { passive: true });
        return () => {
            element.removeEventListener("pointerover", over);
            element.removeEventListener("pointerdown", hide);
            element.removeEventListener("pointerout", out);
            element.removeEventListener("focusin", focus);
            element.removeEventListener("focusout", hide);
            element.removeEventListener("click", pressed);
            cancelAnimationFrame(frame);
            element.removeEventListener("scroll", hide);
            window.removeEventListener("scroll", hide);
        };
    }, [root]);

    // Placed once its words are in, so that its own size keeps it on the screen: over the mark, or under it near the
    // top of the window.
    useLayoutEffect(() => {
        const element = tooltip.current;
        if (!element || !tip) return;
        const { box } = tip;
        const below = box.top < element.offsetHeight + 24;
        const half = Math.min(element.offsetWidth / 2 + 6, window.innerWidth / 2);
        const x = Math.max(half, Math.min(window.innerWidth - half, box.left + box.width / 2));
        element.dataset.place = below ? "below" : "above";
        element.style.setProperty("--x", `${x.toFixed(0)}px`);
        element.style.setProperty("--y", `${(below ? box.bottom : box.top).toFixed(0)}px`);
    }, [tip]);

    return (
        <aside id="tip" role="tooltip" hidden={tip === null} ref={tooltip}>
            <p>{tip?.text}</p>
        </aside>
    );
}
