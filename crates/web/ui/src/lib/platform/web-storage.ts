// The `ValueStore` adapter over `sessionStorage` or `localStorage`, as JSON.
// Storage can be off, full or hold something else under the key: none of
// that throws. The storage is named by a function because reading
// `localStorage` itself throws where storage is blocked.

import type { ValueStore } from "../value-store";

export function createWebValueStore(storage: () => Storage): ValueStore {
    return {
        get(key) {
            try {
                const text = storage().getItem(key);
                return text === null ? undefined : JSON.parse(text);
            } catch {
                return undefined;
            }
        },
        set(key, value) {
            try {
                storage().setItem(key, JSON.stringify(value));
            } catch {
                // The value then lasts only until the page reloads.
            }
        },
    };
}
