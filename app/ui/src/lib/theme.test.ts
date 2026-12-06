import { describe, expect, it } from "vitest";
import { createThemeSetting } from "./theme";
import type { ValueStore } from "./value-store";

function memoryValues(initial: Record<string, unknown> = {}): ValueStore {
    const values = new Map(Object.entries(initial));
    return { get: (key) => values.get(key), set: (key, value) => values.set(key, value) };
}

describe("the theme setting", () => {
    it("is light until the reader chooses dark", () => {
        expect(createThemeSetting(memoryValues()).themeStore.get()).toBe("light");
        expect(createThemeSetting(memoryValues({ "rawr.theme": "sepia" })).themeStore.get()).toBe("light");
    });

    it("keeps the reader's choice for the next visit", () => {
        const values = memoryValues();
        createThemeSetting(values).toggle();
        expect(createThemeSetting(values).themeStore.get()).toBe("dark");
    });

    it("toggles back to light", () => {
        const setting = createThemeSetting(memoryValues({ "rawr.theme": "dark" }));
        setting.toggle();
        expect(setting.themeStore.get()).toBe("light");
    });
});
