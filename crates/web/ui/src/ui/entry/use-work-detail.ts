import type { WorkDetail } from "@rawr/types/WorkDetail";
import { useEffect, useState } from "react";
import type { ApiResult } from "../../lib/api/client";
import { useApp } from "../app-context";
import { useStore } from "../use-store";

export type WorkDetailState = { kind: "loading" } | ApiResult<WorkDetail>;

/** The server's record of one work's versions. Asked again when the server comes back. */
export function useWorkDetail(id: number): WorkDetailState {
    const { api, sync } = useApp();
    const { online } = useStore(sync.syncStore);
    const [loaded, setLoaded] = useState<{ id: number; result: ApiResult<WorkDetail> } | null>(null);
    useEffect(() => {
        if (!online) return;
        let current = true;
        void api.work(id).then((result) => {
            if (current) setLoaded({ id, result });
        });
        return () => {
            current = false;
        };
    }, [api, id, online]);
    if (loaded?.id === id) return loaded.result;
    return online ? { kind: "loading" } : { kind: "offline" };
}
