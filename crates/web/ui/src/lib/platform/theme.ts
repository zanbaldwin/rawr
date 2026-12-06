import type { Readable } from "../store";
import type { Theme } from "../theme";

/** The colour of the browser's own bar for each theme: the desk behind the banner. */
const BAR_COLOURS: Readonly<Record<Theme, string>> = { light: "#e6d6b3", dark: "#140f0b" };

/** Sets `data-theme` on <html> and the browser bar's colour, and follows each change. Call once from main, before
 * the first render. */
export function applyTheme(themeStore: Readable<Theme>): void {
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const apply = () => {
        const theme = themeStore.get();
        document.documentElement.dataset.theme = theme;
        bar?.setAttribute("content", BAR_COLOURS[theme]);
    };
    apply();
    themeStore.subscribe(apply);
}
