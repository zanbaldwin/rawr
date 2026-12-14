import { useEffect, useEffectEvent } from "react";
import { textFieldOf } from "../text-field";

interface CatalogueKeys {
    /** J and K: the next or the previous card or entry. */
    walk: (step: 1 | -1) => void;
    /** F. Says whether it did something. */
    toggleFilters: () => boolean;
    /** Esc. `field`: the text field it was pressed in, if any. Says whether it did something. */
    escape: (field: Element | null) => boolean;
}

/** The catalogue's keys, outside text fields and modal dialogs. `/` belongs to the search field, C and H to each card
 * and the entry. */
export function useCatalogueKeys(keys: CatalogueKeys): void {
    const onKey = useEffectEvent((event: KeyboardEvent) => {
        // A modal dialog over the catalogue, such as Upload, handles its own keys.
        if (event.target instanceof Element && event.target.closest("dialog:modal")) return;
        const field = textFieldOf(event.target);
        const plain = field === null && !event.ctrlKey && !event.metaKey && !event.altKey;
        const key = event.key.toLowerCase();
        let done = false;
        if ((key === "j" || key === "k") && plain) {
            keys.walk(key === "j" ? 1 : -1);
            done = true;
        } else if (key === "f" && plain) {
            done = keys.toggleFilters();
        } else if (event.key === "Escape") {
            done = keys.escape(field);
        }
        if (done) event.preventDefault();
    });
    useEffect(() => {
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
}
