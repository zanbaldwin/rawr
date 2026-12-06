import { Icon } from "../icon";

interface Props {
    /** On a card, the buttons show their keys and Hide is quiet. */
    on: "card" | "entry";
    /** The work's place in the queue, from 1, or 0. */
    place: number;
    hidden: boolean;
    onConsider: () => void;
    onHide: (button: HTMLButtonElement) => void;
}

/** Consider and Hide, on a card's foot and in the entry's header. */
export function QueueButtons({ on, place, hidden, onConsider, onHide }: Props) {
    const card = on === "card";
    return (
        <menu aria-label="Queue">
            <li>
                <button
                    type="button"
                    aria-pressed={place > 0}
                    aria-keyshortcuts="c"
                    title={
                        place > 0
                            ? `In the queue, number ${place}. Press to take it out (C)`
                            : "Consider for your next read (C)"
                    }
                    onClick={onConsider}
                >
                    <Icon name="bookmark" />
                    <span>{place > 0 ? "In queue" : "Consider"}</span>
                    {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a <kbd> takes no focus; aria-keyshortcuts announces the key. */}
                    {card && <kbd aria-hidden="true">C</kbd>}
                </button>
            </li>
            <li>
                <button
                    className={card ? "quiet" : undefined}
                    type="button"
                    aria-keyshortcuts="h"
                    title={hidden ? "Bring back to the results (H)" : "Hide from the results until this tab closes (H)"}
                    onClick={(event) => onHide(event.currentTarget)}
                >
                    <Icon name={hidden ? "eye" : "minus"} />
                    <span>{hidden ? "Unhide" : "Hide"}</span>
                    {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a <kbd> takes no focus; aria-keyshortcuts announces the key. */}
                    {card && <kbd aria-hidden="true">H</kbd>}
                </button>
            </li>
        </menu>
    );
}
