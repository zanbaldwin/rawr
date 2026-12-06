import type { PointerEvent } from "react";
import { useEffect, useRef } from "react";

interface Drag {
    /** The bin where the drag started. */
    anchor: number;
    /** The bin under the pointer. */
    at: number;
    moved: boolean;
    /** Puts back the choice from before the drag. */
    restore: () => void;
    /** Stops listening for Escape. */
    release: () => void;
}

interface Options {
    bins: number;
    /** Saves the choice that a drag changes; the function it gives puts it back. */
    save: () => () => void;
    /** `settled`: the drag has ended. */
    onBrush: (anchor: number, at: number, settled: boolean) => void;
    onPress: (bin: number, extend: boolean) => void;
}

/** A drag across a row of bars chooses a range, once per frame and only when the bar under the pointer changes; a
 * press without a drag is `onPress`. Escape, or a cancelled pointer, puts back the choice from before the drag. The
 * bars' own clicks are the way for the keyboard. */
export function useBrush({ bins, save, onBrush, onPress }: Options) {
    const drag = useRef<Drag | null>(null);
    const frame = useRef(0);

    const stop = () => {
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        const ended = drag.current;
        drag.current = null;
        ended?.release();
        return ended;
    };
    const abort = () => stop()?.restore();
    useEffect(
        () => () => {
            cancelAnimationFrame(frame.current);
            drag.current?.release();
        },
        [],
    );

    const binAt = (event: PointerEvent<HTMLElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const bin = Math.floor(((event.clientX - box.left) / box.width) * bins);
        return Math.max(0, Math.min(bins - 1, bin));
    };

    return {
        onPointerDown(event: PointerEvent<HTMLElement>) {
            if (event.button !== 0) return;
            event.preventDefault();
            const list = event.currentTarget;
            const pointer = event.pointerId;
            list.setPointerCapture(pointer);
            const onKey = (key: KeyboardEvent) => {
                if (key.key !== "Escape") return;
                key.preventDefault();
                list.releasePointerCapture(pointer);
                abort();
            };
            window.addEventListener("keydown", onKey);
            const bin = binAt(event);
            drag.current = {
                anchor: bin,
                at: bin,
                moved: false,
                restore: save(),
                release: () => window.removeEventListener("keydown", onKey),
            };
        },
        onPointerMove(event: PointerEvent<HTMLElement>) {
            const current = drag.current;
            if (!current) return;
            const at = binAt(event);
            if (at === current.at) return;
            current.at = at;
            current.moved = true;
            if (frame.current !== 0) return;
            frame.current = requestAnimationFrame(() => {
                frame.current = 0;
                if (drag.current) onBrush(drag.current.anchor, drag.current.at, false);
            });
        },
        onPointerUp(event: PointerEvent<HTMLElement>) {
            const ended = stop();
            if (!ended) return;
            if (ended.moved) onBrush(ended.anchor, ended.at, true);
            else onPress(ended.anchor, event.shiftKey);
        },
        onPointerCancel: abort,
    };
}
