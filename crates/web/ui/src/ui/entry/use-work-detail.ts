import type { WorkDetail } from "@rawr/types/WorkDetail";
import { useEffect, useState } from "react";
import type { ApiResult } from "../../lib/api/client";
import { serverState } from "../../lib/sync/sync";
import { useApp } from "../app-context";
import { useStore } from "../use-store";

export type WorkDetailState = { kind: "loading" } | ApiResult<WorkDetail>;

/** The server's record of one work's versions. Asked again when the server comes back. */
export function useWorkDetail(id: number): WorkDetailState {
    const { api, sync } = useApp();
    const server = serverState(useStore(sync.syncStore));
    const reachable = server === "reachable";
    const [loaded, setLoaded] = useState<{ id: number; result: ApiResult<WorkDetail> } | null>(null);
    useEffect(() => {
        if (!reachable) return;
        let current = true;
        void api.work(id).then((result) => {
            if (current) setLoaded({ id, result });
        });
        return () => {
            current = false;
        };
    }, [api, id, reachable]);
    if (loaded?.id === id) return loaded.result;
    return server === "offline" ? { kind: "offline" } : { kind: "loading" };
}
