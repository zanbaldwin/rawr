import { routeStore } from "../lib/platform/router";
import { useStore } from "../ui/use-store";
import { SyncChip } from "./SyncChip";

const LINKS = [
    { hash: "#/", label: "Library", route: "list" },
    { hash: "#/upload", label: "Upload", route: "upload" },
    { hash: "#/stats", label: "Stats", route: "stats" },
    { hash: "#/about", label: "About", route: "about" },
] as const;

export function Header() {
    const { route } = useStore(routeStore);
    return (
        <header>
            <a href="#/">🦖 rawr</a>
            <nav>
                {LINKS.map((link) => (
                    <a key={link.route} href={link.hash} aria-current={route.name === link.route ? "page" : undefined}>
                        {link.label}
                    </a>
                ))}
            </nav>
            <SyncChip />
        </header>
    );
}
