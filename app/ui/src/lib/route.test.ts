import { describe, expect, it } from "vitest";
import { parseHash, redirectOf, routeToHash, uploadHash, uploadOpen, viewHash } from "./route";

describe("parseHash", () => {
    it("parses the routes", () => {
        expect(parseHash("").route).toEqual({ name: "catalogue" });
        expect(parseHash("#/").route).toEqual({ name: "catalogue" });
        expect(parseHash("#/stats").route).toEqual({ name: "stats" });
        expect(parseHash("#/queue").route).toEqual({ name: "queue" });
    });

    it("keeps the query attached to the catalogue route", () => {
        const state = parseHash("#/?q=coffee&inc=fandom:Naruto&work=900000001");
        expect(state.route).toEqual({ name: "catalogue" });
        expect(state.params.get("q")).toBe("coffee");
        expect(state.params.get("work")).toBe("900000001");
    });

    it("never throws on junk", () => {
        for (const junk of ["#/works/12", "#/nope", "#/stats/extra", "#/%%%", "#/constructor", "#/__proto__"]) {
            expect(parseHash(junk).route.name).toBe("notfound");
        }
    });

    it("round-trips route → hash → route", () => {
        const params = new URLSearchParams({ q: "tea", sort: "title" });
        const back = parseHash(routeToHash({ name: "catalogue" }, params));
        expect(back.route).toEqual({ name: "catalogue" });
        expect(back.params.get("q")).toBe("tea");
    });
});

describe("viewHash", () => {
    it("carries the catalogue state between the catalogue and the queue, with the entry asked for", () => {
        const queue = viewHash(parseHash("#/?q=tea&page=2&work=900000001"), "queue");
        expect(queue).toBe("#/queue?q=tea&page=2");
        expect(viewHash(parseHash(queue), "queue", 900_000_002)).toBe("#/queue?q=tea&page=2&work=900000002");
        expect(viewHash(parseHash(`${queue}&work=900000002`), "catalogue")).toBe("#/?q=tea&page=2");
    });

    it("finds no catalogue state in another view's address", () => {
        expect(viewHash(parseHash("#/stats?q=tea"), "queue")).toBe("#/queue");
    });
});

describe("uploadHash", () => {
    it("opens the upload dialog over the view that is open, and closes it again", () => {
        const opened = uploadHash(parseHash("#/queue?q=tea&work=5"), true);
        expect(uploadOpen(parseHash(opened))).toBe(true);
        expect(parseHash(opened).route).toEqual({ name: "queue" });
        expect(uploadHash(parseHash(opened), false)).toBe("#/queue?q=tea&work=5");
    });

    it("leaves the dialog behind on the way between the catalogue and the queue", () => {
        expect(viewHash(parseHash("#/?q=tea&upload=1"), "queue")).toBe("#/queue?q=tea");
    });
});

describe("redirectOf", () => {
    it("sends an old work link to its entry over the catalogue", () => {
        expect(redirectOf("#/works/12345")).toBe("#/?work=12345");
    });

    it("sends the old Upload and About addresses to Stats, Upload with its dialog open", () => {
        expect(redirectOf("#/upload")).toBe("#/stats?upload=1");
        expect(uploadOpen(parseHash(redirectOf("#/upload")!))).toBe(true);
        expect(redirectOf("#/about")).toBe("#/stats");
        expect(uploadOpen(parseHash("#/stats"))).toBe(false);
    });

    it("leaves every other address alone", () => {
        for (const hash of ["#/", "#/stats", "#/works/", "#/works/abc", "#/works/-3", "#/works/1/2", "#/?work=5"]) {
            expect(redirectOf(hash)).toBeNull();
        }
    });
});
