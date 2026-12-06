// The reader's choice of light or dark, kept on this device. Light unless
// they chose dark.

import type { Readable } from "./store";
import { createStore } from "./store";
import type { ValueStore } from "./value-store";

export type Theme = "light" | "dark";

const KEY = "rawr.theme";

export interface ThemeSetting {
    themeStore: Readable<Theme>;
    toggle: () => void;
}

export function createThemeSetting(values: ValueStore): ThemeSetting {
    const themeStore = createStore<Theme>(values.get(KEY) === "dark" ? "dark" : "light");
    return {
        themeStore,
        toggle() {
            const next = themeStore.get() === "light" ? "dark" : "light";
            themeStore.set(next);
            values.set(KEY, next);
        },
    };
}
