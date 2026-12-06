// The routes and their hash form. The catalogue state and the open entry
// live in the hash query, so back, forward, a reload and a relaunch from
// the Home Screen keep the view; the server only ever sees `/`.

import { assertNever } from "./result";
import type { Readable } from "./store";

export type Route =
    | { name: "catalogue" }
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

export function routeToHash(route: Route, params?: URLSearchParams): string {
    const query = params && params.size > 0 ? `?${params.toString()}` : "";
    switch (route.name) {
        case "catalogue":
            return `#/${query}`;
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
