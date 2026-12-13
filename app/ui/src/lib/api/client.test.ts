import { describe, expect, it } from "vitest";
import type { Fetch } from "../fetch";
import { createApi } from "./client";

function answering(status: number, body: string): Fetch {
    return () => Promise.resolve(new Response(body, { status, headers: { "Content-Type": "application/json" } }));
}

describe("api client", () => {
    it("gives the decoded body of a success", async () => {
        const api = createApi(answering(200, '{"dry_run":true,"target":"books","path":"a.epub"}'));
        expect(await api.exportWork(900_000_001)).toEqual({
            kind: "ok",
            value: { dry_run: true, target: "books", path: "a.epub" },
        });
    });

    it("gives the server's own message for a failure", async () => {
        const api = createApi(answering(404, '{"kind":"not_found","status":404,"message":"no such work","chain":[]}'));
        expect(await api.work(900_000_001)).toEqual({ kind: "error", message: "no such work" });
    });

    it("names the status when a failure has no message", async () => {
        expect(await createApi(answering(502, "<html>")).work(900_000_001)).toEqual({
            kind: "error",
            message: "server answered 502",
        });
    });

    it("says offline when the request does not reach the server", async () => {
        const api = createApi(() => Promise.reject(new TypeError("Failed to fetch")));
        expect(await api.work(900_000_001)).toEqual({ kind: "offline" });
    });
});
