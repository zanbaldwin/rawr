import type { Route } from "../lib/route";
import { useApp } from "./app-context";
import { SearchField } from "./search-field";
import { useStore } from "./use-store";

const SECTIONS: readonly { href: string; label: string; route: Route["name"] }[] = [
    { href: "#/", label: "Library", route: "catalogue" },
    { href: "#/stats", label: "Stats", route: "stats" },
    { href: "#/upload", label: "Upload", route: "upload" },
    { href: "#/about", label: "About", route: "about" },
];

export function Banner() {
    const { router, catalogueStore } = useApp();
    const { route } = useStore(router.routeStore);
    const catalogue = useStore(catalogueStore);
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
                        aria-current={route.name === section.route ? "page" : undefined}
                    >
                        {section.label}
                    </a>
                ))}
            </nav>
            <SearchField catalogue={catalogue} />
        </header>
    );
}
