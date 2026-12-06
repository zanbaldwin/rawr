import { PRESETS, presetOn, togglePreset } from "../../lib/catalogue/presets";
import { PRESET_TEXT } from "../catalogue/preset-text";
import type { Update } from "../catalogue/use-catalogue-state";

const SUGGESTED = PRESETS.find((preset) => preset.key === "unread-long")!;

interface Props {
    onChange: Update;
    onBack: () => void;
}

/** Nothing to compare yet: how to gather candidates. */
export function QueueEmpty({ onChange, onBack }: Props) {
    return (
        <section id="queue-empty" aria-labelledby="queue-empty-title">
            <h3 id="queue-empty-title">Nothing to compare yet</h3>
            <ol>
                <li>
                    Find a few works that might be your next read: a quick view such as{" "}
                    <button
                        type="button"
                        onClick={() =>
                            onChange(
                                (current) =>
                                    presetOn(current, SUGGESTED) ? current : togglePreset(current, SUGGESTED),
                                { work: null },
                            )
                        }
                    >
                        {PRESET_TEXT[SUGGESTED.key].label}
                    </button>
                    , a drawer, a search.
                </li>
                <li>
                    Press <strong>Consider</strong> on a card or in an entry, or press <kbd>C</kbd> on a card. Two to
                    six candidates compare best.
                </li>
                <li>
                    Come back here to see them side by side, choose one, then download its EPUB or send it to your
                    export target.
                </li>
            </ol>
            <p>
                Press <strong>Hide</strong> or <kbd>H</kbd> on a work you do not want to see again. The queue and the
                hidden works last until you close this tab.
            </p>
            <menu>
                <li>
                    <button className="primary" type="button" onClick={onBack}>
                        Back to the catalogue
                    </button>
                </li>
            </menu>
        </section>
    );
}
