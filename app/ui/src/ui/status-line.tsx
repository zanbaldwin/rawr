// A view's own line about what its last command came to, for a few
// seconds. A line that must outlive the view goes to the app-level said.

import { useEffect, useState } from "react";

interface Line {
    text: string;
    failed: boolean;
    /** Each line has its own, so that the same words twice are said twice. */
    serial: number;
}

/** Puts a line in the view's status line; `failed` shows it in the failure ink. */
export type Report = (text: string, failed?: boolean) => void;

const LINE_MS = 7_000;

export function useStatusLine(): { line: Line | null; report: Report } {
    const [line, setLine] = useState<Line | null>(null);
    useEffect(() => {
        if (line === null) return;
        const timer = setTimeout(() => setLine(null), LINE_MS);
        return () => clearTimeout(timer);
    }, [line]);
    const report: Report = (text, failed = false) =>
        setLine((before) => ({ text, failed, serial: (before?.serial ?? 0) + 1 }));
    return { line, report };
}

/** The view's one live region: always in the page, empty when there is nothing to say. */
export function StatusLine({ id, line }: { id: string; line: Line | null }) {
    return (
        <output id={id} aria-live="polite" data-state={line?.failed ? "failed" : undefined}>
            {line && <span key={line.serial}>{line.text}</span>}
        </output>
    );
}
