import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import type { Catalogue } from "../lib/catalogue/catalogue";
import { setText } from "../lib/catalogue/query";
import { useApp } from "./app-context";
import { useCatalogueState } from "./catalogue/use-catalogue-state";
import { Icon } from "./icon";
import { textFieldOf } from "./text-field";
import { useStore } from "./use-store";

/** The banner's search. It always searches the catalogue, from whichever view. */
export function SearchField({ catalogue }: { catalogue: Catalogue | null }) {
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "/" || textFieldOf(event.target) || event.ctrlKey || event.metaKey || event.altKey)
                return;
            event.preventDefault();
            input.current?.focus();
            input.current?.select();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
    return (
        <search aria-label="Search the library">
            <form onSubmit={(event) => event.preventDefault()}>
                <label htmlFor="q" aria-label="Search titles, authors, summaries and tags">
                    <Icon name="search" />
                    {catalogue ? (
                        <CatalogueInput catalogue={catalogue} input={input} />
                    ) : (
                        <input type="search" id="q" ref={input} placeholder="Title, author, summary or tag" disabled />
                    )}
                    {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a <kbd> takes no focus; aria-keyshortcuts announces the key. */}
                    <kbd aria-hidden="true">/</kbd>
                </label>
            </form>
        </search>
    );
}

function CatalogueInput({ catalogue, input }: { catalogue: Catalogue; input: RefObject<HTMLInputElement | null> }) {
    const { router } = useApp();
    const { route } = useStore(router.routeStore);
    const { state, update } = useCatalogueState(catalogue);
    return (
        <input
            type="search"
            id="q"
            ref={input}
            placeholder="Title, author, summary or tag"
            autoComplete="off"
            spellCheck={false}
            aria-keyshortcuts="/"
            value={state.text}
            // Each keystroke replaces the address, so that back leaves the search instead of undoing a letter.
            onChange={(event) => {
                const text = event.target.value;
                update((current) => setText(current, text), { replace: route.name === "catalogue" });
            }}
            onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== "ArrowDown") return;
                event.preventDefault();
                document.querySelector<HTMLElement>("#results ol h3 a")?.focus();
            }}
        />
    );
}
