import { describe, expect, it } from "vitest";
import type { ValueStore } from "../value-store";
import { createSession, EMPTY_SESSION } from "./session";

function memoryStore(initial?: unknown): ValueStore & { saved: () => unknown } {
    const values = new Map<string, unknown>();
    if (initial !== undefined) values.set("rawr.catalogue.session", initial);
    return {
        get: (key) => values.get(key),
        set: (key, value) => values.set(key, structuredClone(value)),
        saved: () => values.get("rawr.catalogue.session"),
    };
}

describe("queue session", () => {
    it("considers each work once, in order, and removes it again", () => {
        const session = createSession(memoryStore());
        session.consider(1);
        session.consider(2);
        session.consider(1);
        session.choose(2);
        expect(session.sessionStore.get()).toEqual({ queue: [1, 2], hidden: [], chosen: 2 });
        session.remove(2);
        expect(session.sessionStore.get()).toEqual({ queue: [1], hidden: [], chosen: null });
    });

    it("chooses only a candidate", () => {
        const session = createSession(memoryStore());
        session.consider(1);
        session.choose(9);
        expect(session.sessionStore.get().chosen).toBeNull();
        session.choose(1);
        session.choose(null);
        expect(session.sessionStore.get().chosen).toBeNull();
    });

    it("takes a hidden work out of the queue, and brings it back when considered", () => {
        const session = createSession(memoryStore());
        session.consider(1);
        session.consider(2);
        session.choose(1);
        session.hide(1);
        expect(session.sessionStore.get()).toEqual({ queue: [2], hidden: [1], chosen: null });
        session.consider(1);
        expect(session.sessionStore.get()).toEqual({ queue: [2, 1], hidden: [], chosen: null });
        session.hide(3);
        session.unhide(3);
        expect(session.sessionStore.get().hidden).toEqual([]);
    });

    it("puts a hidden work back in its place, chosen again, on undo", () => {
        const session = createSession(memoryStore());
        for (const id of [1, 2, 3]) session.consider(id);
        session.choose(2);
        const hidden = session.hide(2);
        session.consider(4);
        session.restore(hidden);
        expect(session.sessionStore.get()).toEqual({ queue: [1, 2, 3, 4], hidden: [], chosen: 2 });
        session.restore(session.hide(9));
        expect(session.sessionStore.get()).toEqual({ queue: [1, 2, 3, 4], hidden: [], chosen: 2 });
    });

    it("moves a candidate to a position, kept within the queue", () => {
        const session = createSession(memoryStore());
        for (const id of [1, 2, 3, 4]) session.consider(id);
        session.move(1, 2);
        expect(session.sessionStore.get().queue).toEqual([2, 3, 1, 4]);
        session.move(4, -1);
        expect(session.sessionStore.get().queue).toEqual([4, 2, 3, 1]);
        session.move(2, 99);
        expect(session.sessionStore.get().queue).toEqual([4, 3, 1, 2]);
        session.move(7, 0);
        expect(session.sessionStore.get().queue).toEqual([4, 3, 1, 2]);
    });

    it("drops the works the library no longer holds, and resets", () => {
        const session = createSession(memoryStore());
        session.consider(1);
        session.consider(2);
        session.choose(2);
        session.hide(3);
        session.retain((id) => id === 1);
        expect(session.sessionStore.get()).toEqual({ queue: [1], hidden: [], chosen: null });
        session.reset();
        expect(session.sessionStore.get()).toEqual(EMPTY_SESSION);
    });

    it("saves every change and starts from the saved session", () => {
        const storage = memoryStore();
        const first = createSession(storage);
        first.consider(5);
        first.choose(5);
        first.hide(6);
        expect(createSession(storage).sessionStore.get()).toEqual({ queue: [5], hidden: [6], chosen: 5 });
    });

    it("reads a damaged session leniently", () => {
        for (const junk of [undefined, null, "queue", 42, [1, 2]]) {
            expect(createSession(memoryStore(junk)).sessionStore.get()).toEqual(EMPTY_SESSION);
        }
        const partly = { queue: [3, "4", 3, -1, 2.5, 5, 6], hidden: [6, {}], chosen: 6 };
        expect(createSession(memoryStore(partly)).sessionStore.get()).toEqual({
            queue: [3, 5],
            hidden: [6],
            chosen: null,
        });
        expect(createSession(memoryStore({ queue: [3], chosen: 3 })).sessionStore.get().chosen).toBe(3);
    });
});
