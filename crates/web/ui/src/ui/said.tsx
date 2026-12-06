// Said: one line about what just happened, with a way back, for a few
// seconds. App-level, so that it outlives the card or entry that spoke.

import type { ReactNode } from "react";
import { createContext, use, useEffect, useState } from "react";

interface SaidAction {
    label: string;
    run: () => void;
}

type Say = (text: string, action?: SaidAction) => void;

const SAID_MS = 7_000;

const SayContext = createContext<Say | null>(null);

export function SaidProvider({ children }: { children: ReactNode }) {
    const [said, setSaid] = useState<{ text: string; action?: SaidAction } | null>(null);
    useEffect(() => {
        if (said === null) return;
        const timer = setTimeout(() => setSaid(null), SAID_MS);
        return () => clearTimeout(timer);
    }, [said]);
    const say: Say = (text, action) => setSaid({ text, action });
    return (
        <SayContext value={say}>
            {children}
            <output id="said" aria-live="polite">
                {said && <span>{said.text}</span>}
                {said?.action && (
                    <button
                        type="button"
                        onClick={() => {
                            setSaid(null);
                            said.action?.run();
                        }}
                    >
                        {said.action.label}
                    </button>
                )}
            </output>
        </SayContext>
    );
}

export function useSay(): Say {
    const say = use(SayContext);
    if (say === null) throw new Error("useSay needs a SaidProvider above it");
    return say;
}
