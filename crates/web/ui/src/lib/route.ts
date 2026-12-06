// The routes and their hash form. The catalogue state and the open entry
// live in the hash query, so back, forward, a reload and a relaunch from
// the Home Screen keep the view; the server only ever sees `/`.

import { assertNever } from "./result";
import type { Readable } from "./store";

export type Route =
    | { name: "catalogue" }
    | { name: "queue" }
    | { name: "upload" }
    | { name: "stats" }
    | { name: "about" }
    | { name: "notfound" };

export interface RouteState {
    route: Route;
    params: URLSearchParams;
}

export interface Router {
    routeStore: Readable<RouteState>;
    /** `replace` changes the current history entry instead of adding one. */
    navigate: (hash: string, options?: { replace?: boolean }) => void;
}

const SINGLE = new Map<string, Route>([
    ["queue", { name: "queue" }],
    ["upload", { name: "upload" }],
    ["stats", { name: "stats" }],
    ["about", { name: "about" }],
]);

function split(hash: string): { segments: string[]; params: URLSearchParams } {
    const raw = hash.startsWith("#") ? hash.slice(1) : hash;
    const [pathPart = "", queryPart = ""] = raw.split("?", 2);
    return { segments: pathPart.split("/").filter((s) => s !== ""), params: new URLSearchParams(queryPart) };
}

/** Never throws on junk: a hand-typed URL must not break the app. */
export function parseHash(hash: string): RouteState {
    const { segments, params } = split(hash);
    if (segments.length === 0) return { route: { name: "catalogue" }, params };
    const single = segments.length === 1 ? SINGLE.get(segments[0]!) : undefined;
    return { route: single ?? { name: "notfound" }, params };
}

/** The address an old link now has: `#/works/<id>` opens that entry over the catalogue. */
export function redirectOf(hash: string): string | null {
    const { segments } = split(hash);
    const id = Number(segments[1]);
    if (segments.length !== 2 || segments[0] !== "works" || !Number.isSafeInteger(id) || id <= 0) return null;
    return `#/?work=${id}`;
}

/** The catalogue and the queue hold the catalogue state and the open entry in their address. The queue keeps the
 * catalogue state so that its way back finds the same results. The other views hold neither. */
export function holdsCatalogue(route: Route): boolean {
    return route.name === "catalogue" || route.name === "queue";
}

/** The catalogue state in an address, without the open entry. */
export function catalogueParams({ route, params }: RouteState): URLSearchParams {
    const kept = new URLSearchParams(holdsCatalogue(route) ? params : undefined);
    kept.delete("work");
    return kept;
}

/** The way between the catalogue and the queue: `view`'s address with the catalogue state of `from`, and the entry
 * `work` open over it. */
export function viewHash(from: RouteState, view: "catalogue" | "queue", work: number | null = null): string {
    const params = catalogueParams(from);
    if (work !== null) params.set("work", String(work));
    return routeToHash({ name: view }, params);
}

export function routeToHash(route: Route, params?: URLSearchParams): string {
    const query = params && params.size > 0 ? `?${params.toString()}` : "";
    switch (route.name) {
        case "catalogue":
            return `#/${query}`;
        case "queue":
            return `#/queue${query}`;
        case "upload":
            return "#/upload";
        case "stats":
            return "#/stats";
        case "about":
            return "#/about";
        case "notfound":
            return "#/404";
        default:
            return assertNever(route);
    }
}
