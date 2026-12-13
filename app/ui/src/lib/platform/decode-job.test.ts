import { describe, expect, it } from "vitest";
import { DecodeError } from "../library/decode";
import { syntheticIndex } from "../library/fixture";
import type { Library } from "../library/library";
import { errorOf, runDecode } from "./decode-job";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("a decode job", () => {
    it("decodes the index from its bytes", () => {
        const response = runDecode({ id: 7, kind: "index", bytes: bytes(JSON.stringify(syntheticIndex())) });
        expect(response).toMatchObject({ id: 7, ok: true });
        expect(response.ok && (response.value as Library).count).toBe(4);
    });

    it("sends a bad payload back as the error that sync tells apart", () => {
        const notJson = runDecode({ id: 1, kind: "index", bytes: bytes("{") });
        const wrongShape = runDecode({
            id: 2,
            kind: "index",
            bytes: bytes(JSON.stringify({ ...syntheticIndex(), format: 99 })),
        });
        expect(!notJson.ok && errorOf(notJson.name, notJson.message)).toBeInstanceOf(SyntaxError);
        expect(!wrongShape.ok && errorOf(wrongShape.name, wrongShape.message)).toBeInstanceOf(DecodeError);
    });

    it("reads summaries of another shape as nothing to keep", () => {
        expect(runDecode({ id: 3, kind: "summaries", bytes: bytes('{"format":2}') })).toEqual({
            id: 3,
            ok: true,
            value: null,
        });
    });
});
