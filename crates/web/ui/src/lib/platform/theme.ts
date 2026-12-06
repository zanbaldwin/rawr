/** Sets `data-theme` on <html> from the system's light or dark setting, and follows its changes. Call once from
 * main, before the first render. */
export function followColourScheme(): void {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
        document.documentElement.dataset.theme = dark.matches ? "dark" : "light";
    };
    apply();
    dark.addEventListener("change", apply);
}
