import { PRESETS, presetOn } from "../../lib/catalogue/presets";
import type { CatalogueState } from "../../lib/catalogue/query";
import { PRESET_TEXT } from "./preset-text";

/** An estimate keeps its own line under the applied filters; the other quick views say what they are beside their filter. */
export function EstimateNote({ state }: { state: CatalogueState }) {
    const on = PRESETS.filter((preset) => presetOn(state, preset));
    const text = on.length === 1 ? PRESET_TEXT[on[0]!.key] : null;
    if (!text?.estimate) return null;
    return (
        <p id="note">
            <mark data-status="updated">Estimate</mark>
            <span>{text.note}</span>
        </p>
    );
}
