import type { Work } from "../../lib/catalogue/work";
import type { Status } from "../../lib/catalogue/work-states";
import { formatNumber, shortFandoms } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import type { Fold } from "../use-fold";
import type { QueueCommands } from "./queue-view";
import { titleId } from "./queue-view";
import { useDragOrder } from "./use-drag-order";

const STATUS_NOTES: Readonly<Record<Status, string>> = {
    complete: "complete",
    progress: "in progress",
    stale: "stale",
};

interface Props {
    candidates: readonly Work[];
    hidden: readonly Work[];
    chosen: number | null;
    fold: Fold;
    onFold: (fold: Fold) => void;
    commands: QueueCommands;
}

/** Every candidate in order, then the hidden works. Folded, a narrow rail. */
export function Lineup({ candidates, hidden, chosen, fold, onFold, commands }: Props) {
    const { session } = useApp();
    const handlesOf = useDragOrder("y", commands.moveTo);
    const open = fold === "open";
    const count = candidates.length;
    return (
        <aside id="lineup" aria-labelledby="lineup-title">
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the fold button is the way in for the keyboard; a press anywhere on the rail is a convenience for the pointer. */}
            <header onClick={open ? undefined : () => onFold("open")}>
                <h3 id="lineup-title">Line-up</h3>
                <data value={count} hidden={count === 0}>
                    {count}
                </data>
                <button
                    type="button"
                    id="lineup-fold"
                    aria-expanded={open}
                    aria-controls="lineup-list"
                    aria-label={open ? "Fold the line-up" : "Unfold the line-up"}
                    title={open ? "Fold the line-up" : "Unfold the line-up"}
                    onClick={(event) => {
                        event.stopPropagation();
                        onFold(open ? "folded" : "open");
                    }}
                >
                    <Icon name="left" />
                </button>
            </header>
            <section id="lineup-list" aria-label="Candidates and hidden works">
                <section aria-labelledby="lineup-candidates">
                    <h4 id="lineup-candidates">
                        Candidates <small>{count}</small>
                    </h4>
                    {count > 1 && <p>Drag to change the order, or use the arrows. The comparison follows it.</p>}
                    {count > 0 ? (
                        <ol>
                            {candidates.map((work, index) => (
                                <li
                                    key={work.id}
                                    {...handlesOf(work.id)}
                                    data-state={chosen === work.id ? "chosen" : undefined}
                                >
                                    <button
                                        type="button"
                                        id={titleId("lineup", work.id)}
                                        title="Open the entry"
                                        onClick={() => commands.open(work.id)}
                                    >
                                        <cite>{work.title}</cite>
                                        <small>
                                            <data value={work.words}>{formatNumber(work.words)}</data> words ·{" "}
                                            {STATUS_NOTES[work.state.status]}
                                        </small>
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={`Move ${work.title} up`}
                                        title="Move up"
                                        disabled={index === 0}
                                        onClick={(event) => commands.step(work, -1, event.currentTarget, "lineup")}
                                    >
                                        <Icon name="up" />
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={`Move ${work.title} down`}
                                        title="Move down"
                                        disabled={index === count - 1}
                                        onClick={(event) => commands.step(work, 1, event.currentTarget, "lineup")}
                                    >
                                        <Icon name="down" />
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${work.title} from the queue`}
                                        title="Remove from the queue"
                                        onClick={() => commands.remove(work, "lineup")}
                                    >
                                        <Icon name="x" />
                                    </button>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p>None yet.</p>
                    )}
                </section>
                <section aria-labelledby="lineup-hidden">
                    <h4 id="lineup-hidden">
                        Hidden <small>{hidden.length}</small>
                    </h4>
                    {hidden.length > 0 ? (
                        <>
                            <ul>
                                {hidden.map((work) => (
                                    <li key={work.id}>
                                        <button
                                            type="button"
                                            title="Open the entry"
                                            onClick={() => commands.open(work.id)}
                                        >
                                            <cite>{work.title}</cite>
                                            <small>{shortFandoms(work.fandoms)[0]}</small>
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`Unhide ${work.title}`}
                                            onClick={() => session.unhide(work.id)}
                                        >
                                            Unhide
                                        </button>
                                    </li>
                                ))}
                            </ul>
                            {hidden.length > 1 && (
                                <menu>
                                    <li>
                                        <button
                                            className="quiet"
                                            type="button"
                                            onClick={() => {
                                                for (const work of hidden) session.unhide(work.id);
                                            }}
                                        >
                                            Unhide all
                                        </button>
                                    </li>
                                </menu>
                            )}
                        </>
                    ) : (
                        <p>
                            Works you hide leave the results. They come back here, or with “show hidden” over the
                            results.
                        </p>
                    )}
                </section>
                <small>Kept until you close this tab.</small>
            </section>
        </aside>
    );
}
