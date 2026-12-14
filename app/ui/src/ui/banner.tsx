import { useRef, useState } from "react";
import type { Route } from "../lib/route";
import { uploadHash, uploadOpen, viewHash } from "../lib/route";
import { plural } from "../lib/wording";
import { useApp } from "./app-context";
import { Icon } from "./icon";
import { SearchField } from "./search-field";
import { UploadDialog } from "./upload-dialog";
import { useStore } from "./use-store";

const SECTIONS: readonly { href: string; label: string; route: Route["name"] }[] = [
    { href: "#/", label: "Library", route: "catalogue" },
    { href: "#/stats", label: "Stats", route: "stats" },
];

export function Banner() {
    const { router, catalogueStore } = useApp();
    const { route } = useStore(router.routeStore);
    const catalogue = useStore(catalogueStore);
    // The queue is part of the library.
    const current = route.name === "queue" ? "catalogue" : route.name;
    return (
        <header>
            <h1>
                rawr<span aria-hidden="true">.</span>
            </h1>
            <nav aria-label="Sections">
                {SECTIONS.map((section) => (
                    <a
                        key={section.route}
                        href={section.href}
                        aria-current={current === section.route ? "page" : undefined}
                    >
                        {section.label}
                    </a>
                ))}
                <UploadOpen />
            </nav>
            <SearchField catalogue={catalogue} />
            <QueueOpen />
            <ThemeToggle />
        </header>
    );
}

/** Upload, over whichever view is open. The address holds the dialog. */
function UploadOpen() {
    const { router } = useApp();
    const address = useStore(router.routeStore);
    // Opened here: closing goes back, so that Back does not open it again. Opened by its address: closing replaces the
    // address.
    const openedHere = useRef(false);
    return (
        <>
            <button
                type="button"
                id="upload-open"
                aria-haspopup="dialog"
                onClick={() => {
                    openedHere.current = true;
                    router.navigate(uploadHash(router.routeStore.get(), true));
                }}
            >
                Upload
            </button>
            <UploadDialog
                open={uploadOpen(address)}
                onClose={() => {
                    if (openedHere.current) router.back();
                    else router.navigate(uploadHash(router.routeStore.get(), false), { replace: true });
                    openedHere.current = false;
                }}
            />
        </>
    );
}

/** The queue, always one press away; pressed again, the way back to the same results. */
function QueueOpen() {
    const { router, session } = useApp();
    const open = useStore(router.routeStore).route.name === "queue";
    const count = useStore(session.sessionStore).queue.length;
    // Each new candidate bumps the count: a new key replays the animation.
    const [seen, setSeen] = useState({ count, bumps: 0 });
    if (count !== seen.count) setSeen({ count, bumps: count > seen.count ? seen.bumps + 1 : seen.bumps });
    return (
        <button
            type="button"
            id="queue-open"
            aria-pressed={open}
            aria-label={`Considering: ${plural(count, "work")}`}
            title="Compare the works you are considering. The queue lasts until you close this tab."
            onClick={() => {
                const latest = router.routeStore.get();
                router.navigate(viewHash(latest, latest.route.name === "queue" ? "catalogue" : "queue"));
            }}
        >
            <Icon name="bookmark" />
            <span>Considering</span>
            <data key={seen.bumps} value={count} data-state={seen.bumps > 0 ? "bump" : undefined}>
                {count}
            </data>
        </button>
    );
}

/** Light or dark. The icon shows the theme a press gives. */
function ThemeToggle() {
    const { theme } = useApp();
    const dark = useStore(theme.themeStore) === "dark";
    return (
        <button
            type="button"
            id="theme-toggle"
            aria-pressed={dark}
            aria-label="Dark theme"
            title={dark ? "Switch to the light theme" : "Switch to the dark theme"}
            onClick={theme.toggle}
        >
            <Icon name={dark ? "sun" : "moon"} />
        </button>
    );
}
