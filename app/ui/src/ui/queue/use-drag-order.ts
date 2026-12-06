import type { DragEvent } from "react";
import { useState } from "react";
import { useApp } from "../app-context";

type Side = "before" | "after";

/** Reorder by drag: the line-up's rows ("y") and the comparison's columns ("x"). The move buttons are the way for
 * the keyboard. `onMove` puts the dragged candidate at a position in the queue, from 0. */
export function useDragOrder(axis: "x" | "y", onMove: (id: number, position: number) => void) {
    const { session } = useApp();
    const [dragged, setDragged] = useState<number | null>(null);
    const [drop, setDrop] = useState<{ id: number; side: Side } | null>(null);

    /** What the cells of a candidate's row or column need to be dragged, and dropped on. */
    return (id: number) => ({
        draggable: true,
        "data-drag": dragged === id ? "dragging" : drop?.id === id ? drop.side : undefined,
        onDragStart(event: DragEvent<HTMLElement>) {
            setDragged(id);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", String(id));
        },
        onDragOver(event: DragEvent<HTMLElement>) {
            if (dragged === null) return;
            event.preventDefault();
            const box = event.currentTarget.getBoundingClientRect();
            const first =
                axis === "x" ? event.clientX - box.left < box.width / 2 : event.clientY - box.top < box.height / 2;
            const side = first ? "before" : "after";
            if (drop?.id !== id || drop.side !== side) setDrop({ id, side });
        },
        onDragLeave(event: DragEvent<HTMLElement>) {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setDrop((current) => (current?.id === id ? null : current));
        },
        onDrop(event: DragEvent<HTMLElement>) {
            if (dragged === null || drop?.id !== id) return;
            event.preventDefault();
            if (dragged === id) return;
            const { queue } = session.sessionStore.get();
            const at = queue.indexOf(id) + (drop.side === "after" ? 1 : 0);
            onMove(dragged, at > queue.indexOf(dragged) ? at - 1 : at);
        },
        onDragEnd() {
            setDragged(null);
            setDrop(null);
        },
    });
}
