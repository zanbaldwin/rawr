import { useState } from "react";
import { epubUrl } from "../../lib/api/client";
import type { Work } from "../../lib/catalogue/work";
import { describeExport } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { useStore } from "../use-store";

export const NEEDS_SERVER = "Needs the library server";

/** What a request to the server came to, as the page says it. */
export interface Outcome {
    text: string;
    failed: boolean;
}

/** Export to target: whether an export runs, and the command that runs one and says how it went. */
export function useExport(): { exporting: boolean; exportWork: (work: Work) => Promise<Outcome> } {
    const { api } = useApp();
    const [exporting, setExporting] = useState(false);
    return {
        exporting,
        async exportWork(work) {
            setExporting(true);
            const result = await api.exportVersion(work.cid);
            setExporting(false);
            return { text: describeExport(result), failed: result.kind !== "ok" };
        },
    };
}

interface Props {
    work: Work;
    /** Export waits while another request runs. */
    busy: boolean;
    onExport: () => void;
    /** In a narrow column: "EPUB" and "Export", with the full words as titles. */
    short?: boolean;
}

/** The two ways to get a work, as the items of a menu: download its EPUB, or export it to the target. */
export function GetWork({ work, busy, onExport, short = false }: Props) {
    const { sync } = useApp();
    const { online } = useStore(sync.syncStore);
    return (
        <>
            <li>
                <a
                    href={online ? epubUrl(work.cid) : undefined}
                    target="_blank"
                    rel="noopener"
                    aria-disabled={!online || undefined}
                    title={online ? (short ? "Download the EPUB" : undefined) : NEEDS_SERVER}
                >
                    <Icon name="import" />
                    <span>{short ? "EPUB" : "Download EPUB"}</span>
                </a>
            </li>
            <li>
                <button
                    type="button"
                    disabled={!online || busy}
                    title={online ? (short ? "Export to target" : undefined) : NEEDS_SERVER}
                    onClick={onExport}
                >
                    <Icon name="send" />
                    <span>{short ? "Export" : "Export to target"}</span>
                </button>
            </li>
        </>
    );
}
