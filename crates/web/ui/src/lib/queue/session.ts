// The consideration queue: the works the reader weighs for their next
// read, the works they hid from the results, and the one they chose. It
// lasts as long as the tab, through a `ValueStore`.

import type { Store } from "../store";
import { createStore } from "../store";
import type { ValueStore } from "../value-store";

export interface Session {
    /** Candidate work IDs, in the reader's order. Never a hidden one. */
    queue: readonly number[];
    hidden: readonly number[];
    /** One of `queue`, or `null`. */
    chosen: number | null;
}

export const EMPTY_SESSION: Session = { queue: [], hidden: [], chosen: null };

const KEY = "rawr.catalogue.session";

function parseIds(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((id): id is number => Number.isSafeInteger(id) && id > 0))];
}

/** Whatever is damaged counts as empty. */
function parseSession(value: unknown): Session {
    if (typeof value !== "object" || value === null) return EMPTY_SESSION;
    const record = value as Record<string, unknown>;
    const hidden = parseIds(record.hidden);
    const queue = parseIds(record.queue).filter((id) => !hidden.includes(id));
    return { queue, hidden, chosen: queue.find((id) => id === record.chosen) ?? null };
}

/** What hiding a work took away, so that `restore` can put it back. */
export interface HiddenWork {
    id: number;
    /** Its place in the queue, from 0, or `null` if it was not a candidate. */
    place: number | null;
    chosen: boolean;
}

export interface QueueSession {
    sessionStore: Store<Session>;
    /** Adds a work to the end of the queue, and brings it back if it was hidden. */
    consider: (id: number) => void;
    remove: (id: number) => void;
    /** Hides a work from the results, and takes it out of the queue. */
    hide: (id: number) => HiddenWork;
    unhide: (id: number) => void;
    /** Undoes a hide: brings the work back, to its old place in the queue and chosen again if it was. */
    restore: (hidden: HiddenWork) => void;
    /** Moves a candidate so that it ends up at `position` (from 0) in the queue. */
    move: (id: number, position: number) => void;
    /** Chooses a candidate, or with `null` chooses none. */
    choose: (id: number | null) => void;
    reset: () => void;
    /** Drops every ID that `held` says the library no longer holds. */
    retain: (held: (id: number) => boolean) => void;
}

export function createSession(storage: ValueStore): QueueSession {
    const sessionStore = createStore(parseSession(storage.get(KEY)));
    sessionStore.subscribe(() => storage.set(KEY, sessionStore.get()));
    const session = sessionStore.get;

    function takeOut(id: number): void {
        const { queue, chosen } = session();
        if (!queue.includes(id)) return;
        sessionStore.patch({ queue: queue.filter((other) => other !== id), chosen: chosen === id ? null : chosen });
    }

    function unhide(id: number): void {
        const { hidden } = session();
        if (hidden.includes(id)) sessionStore.patch({ hidden: hidden.filter((other) => other !== id) });
    }

    return {
        sessionStore,
        consider(id) {
            const { queue, hidden } = session();
            if (queue.includes(id)) return;
            sessionStore.patch({ queue: [...queue, id], hidden: hidden.filter((other) => other !== id) });
        },
        remove: takeOut,
        hide(id) {
            const { queue, chosen } = session();
            const place = queue.indexOf(id);
            takeOut(id);
            const { hidden } = session();
            if (!hidden.includes(id)) sessionStore.patch({ hidden: [...hidden, id] });
            return { id, place: place < 0 ? null : place, chosen: chosen === id };
        },
        unhide,
        restore({ id, place, chosen }) {
            unhide(id);
            const { queue } = session();
            if (place === null || queue.includes(id)) return;
            const next = [...queue];
            next.splice(Math.min(place, next.length), 0, id);
            sessionStore.patch({ queue: next, chosen: chosen ? id : session().chosen });
        },
        move(id, position) {
            const queue = session().queue.filter((other) => other !== id);
            if (queue.length === session().queue.length) return;
            queue.splice(Math.max(0, Math.min(queue.length, position)), 0, id);
            sessionStore.patch({ queue });
        },
        choose(id) {
            const { queue, chosen } = session();
            if (id !== chosen && (id === null || queue.includes(id))) sessionStore.patch({ chosen: id });
        },
        reset() {
            sessionStore.set(EMPTY_SESSION);
        },
        retain(held) {
            const { queue, hidden, chosen } = session();
            const keptQueue = queue.filter(held);
            const keptHidden = hidden.filter(held);
            if (keptQueue.length === queue.length && keptHidden.length === hidden.length) return;
            sessionStore.set({
                queue: keptQueue,
                hidden: keptHidden,
                chosen: chosen !== null && held(chosen) ? chosen : null,
            });
        },
    };
}
