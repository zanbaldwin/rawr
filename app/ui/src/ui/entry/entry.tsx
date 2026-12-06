import type { KeyboardEvent } from "react";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { readWork } from "../../lib/catalogue/work";
import { formatNumber } from "../../lib/wording";
import { useApp } from "../app-context";
import { QueueButtons } from "../catalogue/queue-buttons";
import type { Update } from "../catalogue/use-catalogue-state";
import { Icon } from "../icon";
import { useSay } from "../said";
import { textFieldOf } from "../text-field";
import { useStore } from "../use-store";
import { EntryActions } from "./entry-actions";
import { EntryBody } from "./entry-body";

interface Props {
    catalogue: Catalogue;
    /** The open entry's row. */
    row: number | null;
    showHidden: boolean;
    terms: readonly string[];
    /** The rows that J and K walk. */
    walked: Uint32Array;
    onOpen: (row: number, replace: boolean) => void;
    onStep: (step: 1 | -1) => void;
    onClose: () => void;
    onChange: Update;
}

/** The full catalogue entry: a drawer over the right of the sheets, the whole screen on a phone. */
export function Entry({ catalogue, row, showHidden, terms, walked, onOpen, onStep, onClose, onChange }: Props) {
    const { session } = useApp();
    const say = useSay();
    const { queue, hidden: hiddenIds } = useStore(session.sessionStore);
    // The last entry stays in the drawer while it slides away.
    const [shown, setShown] = useState(row);
    if (row !== null && row !== shown) setShown(row);
    const open = row !== null;
    const work = shown === null ? null : readWork(catalogue, shown);
    const shownId = work?.id ?? null;

    const dialog = useRef<HTMLDialogElement>(null);
    const article = useRef<HTMLElement>(null);
    const returnTo = useRef<Element | null>(null);
    // An entry open from the start (a reload, a link) leaves the focus where the page puts it.
    const wasOpen = useRef(open);
    useEffect(() => {
        const element = dialog.current;
        if (open && !wasOpen.current) {
            returnTo.current = document.activeElement;
            const close = element?.querySelector<HTMLElement>("#detail-close");
            const back = element?.querySelector<HTMLElement>("#detail-back");
            (close?.offsetParent ? close : back)?.focus({ preventScroll: true });
        } else if (!open && wasOpen.current) {
            const card = document.getElementById(`t${shownId}`)?.querySelector("a");
            const before =
                returnTo.current instanceof HTMLElement && returnTo.current.isConnected ? returnTo.current : null;
            (card ?? before)?.focus({ preventScroll: true });
        }
        wasOpen.current = open;
    }, [open, shownId]);
    // Each entry starts at its top, and the card under the drawer follows.
    useEffect(() => {
        if (row === null) return;
        if (article.current) article.current.scrollTop = 0;
        const id = catalogue.library.id[row];
        document.getElementById(`t${id}`)?.closest("article")?.scrollIntoView({ block: "nearest" });
    }, [catalogue, row]);

    if (work === null) return <dialog id="detail" aria-labelledby="detail-title" ref={dialog} />;

    const at = walked.indexOf(work.row);
    const place = queue.indexOf(work.id) + 1;
    const hidden = hiddenIds.includes(work.id);
    const consider = () => (place > 0 ? session.remove(work.id) : session.consider(work.id));
    const hide = () => {
        if (hidden) {
            session.unhide(work.id);
            return;
        }
        const next = walked[at + 1] ?? walked[at - 1];
        const taken = session.hide(work.id);
        say(`Hidden: ${work.title}`, { label: "Undo", run: () => session.restore(taken) });
        // Hiding moves on to the next entry, so that a run of works can be judged one after the other.
        if (showHidden || at < 0) return;
        if (next === undefined) onClose();
        else onOpen(next, true);
    };
    const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
        if (textFieldOf(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key === "c") consider();
        else if (key === "h") hide();
        else return;
        event.preventDefault();
    };

    return (
        <dialog id="detail" aria-labelledby="detail-title" open={open} ref={dialog} onKeyDown={onKeyDown}>
            <header>
                <button type="button" id="detail-back" onClick={onClose}>
                    <Icon name="left" />
                    <span>Back</span>
                </button>
                <menu aria-label="Entries">
                    <li>
                        <button
                            className="quiet"
                            type="button"
                            aria-keyshortcuts="k"
                            aria-label="Previous entry"
                            title="Previous entry (K)"
                            disabled={at <= 0}
                            onClick={() => onStep(-1)}
                        >
                            <Icon name="up" />
                        </button>
                    </li>
                    <li>
                        <button
                            className="quiet"
                            type="button"
                            aria-keyshortcuts="j"
                            aria-label="Next entry"
                            title="Next entry (J)"
                            disabled={at < 0 || at >= walked.length - 1}
                            onClick={() => onStep(1)}
                        >
                            <Icon name="down" />
                        </button>
                    </li>
                </menu>
                <h2 id="detail-title">
                    Entry{" "}
                    {at >= 0 && (
                        <data value={at + 1}>
                            {formatNumber(at + 1)} of {formatNumber(walked.length)}
                        </data>
                    )}
                </h2>
                <QueueButtons on="entry" place={place} hidden={hidden} onConsider={consider} onHide={hide} />
                <button
                    className="quiet"
                    type="button"
                    id="detail-close"
                    aria-label="Close the entry"
                    title="Close (Esc)"
                    onClick={onClose}
                >
                    <Icon name="x" />
                </button>
            </header>
            {/* Each work starts afresh: its tags folded, its actions with no outcome. */}
            <Fragment key={work.id}>
                <EntryBody
                    catalogue={catalogue}
                    work={work}
                    terms={terms}
                    article={article}
                    onOpen={(other) => onOpen(other, false)}
                    onChange={onChange}
                />
                <EntryActions work={work} />
            </Fragment>
        </dialog>
    );
}
