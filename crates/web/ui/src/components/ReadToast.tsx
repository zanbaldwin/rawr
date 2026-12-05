// The "marked as read" toast with its Undo button. App-level, so it
// survives navigating away from the work straight after marking it.

import type { ReadEventDto } from "@rawr/types/ReadEventDto";
import { useEffect } from "react";
import { reads } from "../data/instance";
import { createStore } from "../lib/store";
import { isoToDays } from "../lib/sync/reads";
import { formatDay } from "../lib/wording";
import { useStore } from "../ui/use-store";

interface ToastState {
    event: ReadEventDto | null;
    error: string | null;
}

const UNDO_WINDOW_MS = 8_000;

const toastStore = createStore<ToastState>({ event: null, error: null });

export function showReadToast(event: ReadEventDto): void {
    toastStore.set({ event, error: null });
}

export function ReadToast() {
    const { event, error } = useStore(toastStore);

    // biome-ignore lint/correctness/useExhaustiveDependencies: replaced by the new UI
    useEffect(() => {
        if (event === null) return;
        const timer = setTimeout(() => toastStore.set({ event: null, error: null }), UNDO_WINDOW_MS);
        return () => clearTimeout(timer);
    }, [event, error]);

    if (event === null) return null;

    const undo = async () => {
        try {
            await reads.undo(event);
            toastStore.set({ event: null, error: null });
        } catch (e) {
            toastStore.set({ event, error: e instanceof Error ? e.message : String(e) });
        }
    };

    const what = event.chapter_update ? "New chapter marked as read" : "Marked as read";
    return (
        <div role="status">
            <span>{error ? `Undo failed: ${error}` : `${what} on ${formatDay(isoToDays(event.date))}.`}</span>
            <button type="button" onClick={() => void undo()}>
                {error ? "Try again" : "Undo"}
            </button>
        </div>
    );
}
