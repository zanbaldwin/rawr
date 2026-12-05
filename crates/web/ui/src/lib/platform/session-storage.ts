// The `ValueStore` adapter over `sessionStorage`, as JSON. Storage can be
// off, full or hold something else under the key: none of that throws.

import type { ValueStore } from "../value-store";

export function createSessionValueStore(): ValueStore {
    return {
        get(key) {
            try {
                const text = sessionStorage.getItem(key);
                return text === null ? undefined : JSON.parse(text);
            } catch {
                return undefined;
            }
        },
        set(key, value) {
            try {
                sessionStorage.setItem(key, JSON.stringify(value));
            } catch {
                // The session then lasts only until the page reloads.
            }
        },
    };
}
