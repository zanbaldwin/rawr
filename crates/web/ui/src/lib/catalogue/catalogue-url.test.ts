import { describe, expect, it } from "vitest";
import { isoToDays } from "../days";
import { parseHash } from "../route";
import { catalogueHash, stateFromParams, stateToParams, workFromParams } from "./catalogue-url";
import { catalogueWith } from "./fixture";
import type { CatalogueState } from "./query";
import { DEFAULT_STATE, setChoice, setRange } from "./query";

const { facets } = catalogueWith([{}]);
const parse = (query: string) => stateFromParams(new URLSearchParams(query), facets);

describe("catalogue URL", () => {
    it("gives a clean view a clean address", () => {
        expect(stateToParams(DEFAULT_STATE).toString()).toBe("");
        expect(parse("")).toEqual(DEFAULT_STATE);
    });

    it("round-trips every part of the state", () => {
        let state: CatalogueState = { ...DEFAULT_STATE, text: "café & crème" };
        state = setChoice(state, "freeform", "Coffee: Black", "include");
        state = setChoice(state, "freeform", "Angst", "exclude");
        state = setChoice(state, "rating", "?", "include");
        state = setRange(state, "length", { from: 1_000, to: 20_000 });
        state = setRange(state, "published", { to: isoToDays("2020-01-01") });
        state = { ...state, sort: "updated-old", page: 3, pageSize: 50, browseAll: true, showHidden: true };
        const params = stateToParams(state);
        expect(params.getAll("inc")).toEqual(["rating:?", "freeform:Coffee: Black"]);
        expect(params.get("published")).toBe("..2020-01-01");
        expect(stateFromParams(new URLSearchParams(params.toString()), facets)).toEqual(state);
    });

    it("drops unknown facets and values, and malformed choices", () => {
        const state = parse("inc=nope:Fluff&inc=freeform:Nope&inc=Fluff&exc=freeform:Fluff&inc=fandom:Fandom%20Two");
        expect(state.choices).toEqual({
            freeform: new Map([["Fluff", "exclude"]]),
            fandom: new Map([["Fandom Two", "include"]]),
        });
    });

    it("keeps the ends of a range that parse and drops the rest", () => {
        const state = parse(
            "length=12k..500&published=2023-02-29..2024-01-01&updated=..&added=junk&length=1..2&rating=1..2",
        );
        expect(state.ranges).toEqual({ length: { to: 500 }, published: { to: isoToDays("2024-01-01") } });
        expect(parse("length=-5..x").ranges).toEqual({});
    });

    it("falls back to the defaults for a junk sort, page, page size or flag", () => {
        expect(parse("sort=random&page=0&per=30&all=yes&hidden=true")).toEqual(DEFAULT_STATE);
        expect(parse("page=2.5").page).toBe(1);
        expect(parse("page=abc").page).toBe(1);
        expect(parse("q=coffee&page=2").page).toBe(2);
    });

    it("carries the open entry beside the state", () => {
        const state = setChoice({ ...DEFAULT_STATE, text: "tea" }, "fandom", "Fandom One", "include");
        const { route, params } = parseHash(catalogueHash(state, 900_000_001));
        expect(route).toEqual({ name: "catalogue" });
        expect(workFromParams(params)).toBe(900_000_001);
        expect(stateFromParams(params, facets)).toEqual(state);
        expect(catalogueHash(DEFAULT_STATE, null)).toBe("#/");
    });

    it("drops a junk entry", () => {
        for (const junk of ["work=", "work=abc", "work=-4", "work=1.5", ""]) {
            expect(workFromParams(new URLSearchParams(junk))).toBeNull();
        }
    });
});
