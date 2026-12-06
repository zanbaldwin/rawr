import { useState } from "react";
import { flushSync } from "react-dom";

interface Confirm {
    asking: boolean;
    /** Opens the question and focuses the button that keeps things as they are, or closes it and focuses the button
     * that asked. */
    ask: (open: boolean) => void;
    /** Closes the question and leaves the focus alone, for a command that puts it elsewhere. */
    close: () => void;
}

/** The inline ask-then-confirm before a command that cannot be undone. */
export function useConfirm(askId: string, keepId: string): Confirm {
    const [asking, setAsking] = useState(false);
    return {
        asking,
        ask(open) {
            flushSync(() => setAsking(open));
            document.getElementById(open ? keepId : askId)?.focus();
        },
        close: () => setAsking(false),
    };
}
