import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import type { Work } from "../../lib/catalogue/work";
import { readWork } from "../../lib/catalogue/work";
import { viewHash } from "../../lib/route";
import { formatNumber, plural } from "../../lib/wording";
import { useApp } from "../app-context";
import { useCatalogueKeys } from "../catalogue/use-catalogue-keys";
import { useCatalogueState } from "../catalogue/use-catalogue-state";
import { Entry } from "../entry/entry";
import type { Outcome } from "../entry/get-work";
import { useExport } from "../entry/get-work";
import { Icon } from "../icon";
import { useBodyState } from "../use-body-state";
import { useFold } from "../use-fold";
import { useStore } from "../use-store";
import { useTitle } from "../use-title";
import { Choice } from "./choice";
import { Comparison } from "./comparison";
import { Lineup } from "./lineup";
import { QueueEmpty } from "./queue-empty";

/** Where a candidate's buttons are. Each place has a title button per candidate, which takes the focus back. */
export type Area = "lineup" | "compare";

export function titleId(area: Area, id: number): string {
    return `${area}-${id}`;
}

export function chooseId(id: number): string {
    return `choose-${id}`;
}

/** What a candidate's buttons do, in the line-up and the comparison. */
export interface QueueCommands {
    /** Opens the entry over the queue. */
    open: (id: number) => void;
    /** Moves by one place. `from`: the button pressed. The focus stays on it, or moves to the title when it can go
     * no further. */
    step: (work: Work, step: 1 | -1, from: HTMLButtonElement, area: Area) => void;
    /** Puts a candidate at a position in the queue, from 0. */
    moveTo: (id: number, position: number) => void;
    /** Takes a candidate out; the focus moves to its neighbour's title. */
    remove: (work: Work, area: Area) => void;
    /** Chooses the candidate, or unchooses it if it was chosen. */
    choose: (work: Work) => void;
    export: (work: Work) => void;
}

/** A line about what just happened in the queue. Each has its own number, so that the same words twice are said
 * twice. */
interface Said extends Outcome {
    serial: number;
}

/** How long a line about what just happened stays. */
const SAID_MS = 7_000;

/** The works of `ids` that the library holds, in that order. */
function worksOf(catalogue: Catalogue, ids: readonly number[]): Work[] {
    return ids.flatMap((id) => {
        const row = catalogue.rows.get(id);
        return row === undefined ? [] : [readWork(catalogue, row)];
    });
}

/** The consideration queue: the line-up, the choice and the comparison, with the entry drawer over them. */
export function QueueView({ catalogue }: { catalogue: Catalogue }) {
    const { router, session } = useApp();
    const { work: entryId, update } = useCatalogueState(catalogue);
    const { queue, hidden, chosen } = useStore(session.sessionStore);
    const [fold, setFold] = useFold("lineup");
    const [asking, setAsking] = useState(false);
    const [said, setSaid] = useState<Said | null>(null);
    const { exporting, exportWork } = useExport();
    const candidates = worksOf(catalogue, queue);
    const hiddenWorks = worksOf(catalogue, hidden);
    const chosenWork = candidates.find((work) => work.id === chosen) ?? null;
    const walked = Uint32Array.from(candidates, (work) => work.row);
    const entryRow = entryId === null ? null : (catalogue.rows.get(entryId) ?? null);
    const empty = candidates.length === 0 && hiddenWorks.length === 0;

    useBodyState("lineup", fold);
    useBodyState("detail", entryRow === null ? "closed" : "open");
    useTitle(entryRow === null ? "Considering: rawr" : `${catalogue.library.title[entryRow]}: rawr`);
    useEffect(() => {
        if (said === null) return;
        const timer = setTimeout(() => setSaid(null), SAID_MS);
        return () => clearTimeout(timer);
    }, [said]);

    const say = (text: string, failed = false) =>
        setSaid((before) => ({ text, failed, serial: (before?.serial ?? 0) + 1 }));
    const show = (id: number | null, replace = false) =>
        router.navigate(viewHash(router.routeStore.get(), "queue", id), { replace });
    const back = () => router.navigate(viewHash(router.routeStore.get(), "catalogue"));
    const stepEntry = (step: 1 | -1) => {
        const at = entryRow === null ? -1 : walked.indexOf(entryRow);
        const to = walked[at + step];
        if (at >= 0 && to !== undefined) show(catalogue.library.id[to]!, true);
    };
    const ask = (open: boolean) => {
        flushSync(() => setAsking(open));
        document.getElementById(open ? "reset-keep" : "reset-ask")?.focus();
    };
    const reset = () => {
        flushSync(() => {
            session.reset();
            setAsking(false);
            say("The queue is empty and every hidden work is back.");
        });
        document.getElementById("queue-back")?.focus();
    };

    useCatalogueKeys({
        walk(step) {
            if (entryRow !== null) stepEntry(step);
        },
        toggleFilters: () => false,
        escape() {
            if (entryRow !== null) {
                show(null);
                return true;
            }
            if (asking) {
                ask(false);
                return true;
            }
            return false;
        },
    });

    const commands: QueueCommands = {
        open: (id) => show(id),
        moveTo(id, position) {
            flushSync(() => session.move(id, position));
            const { queue: moved } = session.sessionStore.get();
            const title = candidates.find((work) => work.id === id)?.title;
            if (title !== undefined) say(`Moved ${title} to place ${moved.indexOf(id) + 1} of ${moved.length}.`);
        },
        step(work, step, from, area) {
            commands.moveTo(work.id, session.sessionStore.get().queue.indexOf(work.id) + step);
            (from.disabled ? document.getElementById(titleId(area, work.id)) : from)?.focus();
        },
        remove(work, area) {
            const before = session.sessionStore.get().queue;
            const at = before.indexOf(work.id);
            const neighbour = before[at + 1] ?? before[at - 1];
            flushSync(() => {
                session.remove(work.id);
                say(`Removed ${work.title} from the queue.`);
            });
            const next = neighbour === undefined ? null : document.getElementById(titleId(area, neighbour));
            (next ?? document.getElementById("queue-back"))?.focus();
        },
        choose(work) {
            const choosing = session.sessionStore.get().chosen !== work.id;
            flushSync(() => session.choose(choosing ? work.id : null));
            if (choosing) document.querySelector<HTMLElement>("#choice a")?.focus();
        },
        export(work) {
            void exportWork(work).then((outcome) => say(outcome.text, outcome.failed));
        },
    };

    return (
        <>
            <section id="queue" aria-labelledby="queue-title" data-state={empty ? "empty" : undefined}>
                <header>
                    <h2 id="queue-title">Considering</h2>
                    <p id="queue-count">
                        <Count candidates={candidates.length} hidden={hiddenWorks.length} />
                    </p>
                    {/* The queue's one live region: always in the page, empty when there is nothing to say. */}
                    <output id="queue-say" aria-live="polite" data-state={said?.failed ? "failed" : undefined}>
                        {said && <span key={said.serial}>{said.text}</span>}
                    </output>
                    <p>
                        <Icon name="pending" />
                        The queue and the hidden works last until you close this tab.
                    </p>
                    <menu>
                        <li>
                            <button
                                className="danger"
                                type="button"
                                id="reset-ask"
                                aria-expanded={asking}
                                aria-controls="reset-confirm"
                                disabled={empty}
                                onClick={() => ask(!asking)}
                            >
                                Reset…
                            </button>
                        </li>
                        <li>
                            <button type="button" id="queue-back" onClick={back}>
                                <Icon name="left" />
                                <span>Back to the catalogue</span>
                            </button>
                        </li>
                    </menu>
                </header>
                <section id="reset-confirm" aria-label="Reset the queue?" hidden={!asking}>
                    <p>
                        This empties the queue
                        {candidates.length > 0 && ` (${plural(candidates.length, "work")})`}
                        {hiddenWorks.length > 0 && ` and brings back ${plural(hiddenWorks.length, "hidden work")}`}. The
                        choice goes too. This cannot be undone.
                    </p>
                    <menu>
                        <li>
                            <button className="primary danger" type="button" id="reset-yes" onClick={reset}>
                                Reset the queue and hidden works
                            </button>
                        </li>
                        <li>
                            <button type="button" id="reset-keep" onClick={() => ask(false)}>
                                Keep them
                            </button>
                        </li>
                    </menu>
                </section>
                <Lineup
                    candidates={candidates}
                    hidden={hiddenWorks}
                    chosen={chosen}
                    fold={fold}
                    onFold={setFold}
                    commands={commands}
                />
                {chosenWork && (
                    <Choice
                        work={chosenWork}
                        exporting={exporting}
                        onExport={() => commands.export(chosenWork)}
                        onUndo={() => {
                            // The choice leaves the page: the focus goes back to the column's own Choose.
                            flushSync(() => session.choose(null));
                            document.getElementById(chooseId(chosenWork.id))?.focus();
                        }}
                    />
                )}
                <section id="compare" aria-label="Comparison">
                    {candidates.length > 0 ? (
                        <Comparison
                            candidates={candidates}
                            chosen={chosen}
                            today={catalogue.today}
                            exporting={exporting}
                            commands={commands}
                        />
                    ) : (
                        <QueueEmpty onChange={update} onBack={back} />
                    )}
                </section>
            </section>
            <Entry
                catalogue={catalogue}
                row={entryRow}
                showHidden={false}
                terms={[]}
                walked={walked}
                onOpen={(row, replace) => show(catalogue.library.id[row]!, replace)}
                onStep={stepEntry}
                onClose={() => show(null)}
                onChange={update}
            />
        </>
    );
}

function Count({ candidates, hidden }: { candidates: number; hidden: number }) {
    const hiddenCount = <data value={hidden}>{formatNumber(hidden)}</data>;
    if (candidates > 0) {
        return (
            <>
                <data value={candidates}>{formatNumber(candidates)}</data>{" "}
                {candidates === 1 ? "candidate" : "candidates"}
                {hidden > 0 && <>, {hiddenCount} hidden</>}
            </>
        );
    }
    return hidden > 0 ? <>No candidates, {hiddenCount} hidden</> : "Nothing gathered yet";
}
