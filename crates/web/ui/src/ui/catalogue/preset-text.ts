import type { Preset } from "../../lib/catalogue/presets";

interface PresetText {
    label: string;
    /** A shorter name for the tab, where the label is long. */
    tab?: string;
    note: string;
    /** The quick view shows an estimate, not a fact. */
    estimate?: true;
}

export const PRESET_TEXT: Readonly<Record<Preset["key"], PresetText>> = {
    "unread-long": {
        label: "Unread long completes",
        note: "Complete works you have not read, 50,000 words or more. Longest first.",
    },
    stale: {
        label: "Stale WIPs",
        note: "Works in progress with no update on AO3 for two years or more. Oldest update first.",
    },
    likely: {
        label: "Likely updated since archived",
        tab: "Likely updated",
        note: "An estimate from each work’s own dates, not from AO3: its average gap between chapters says when the next was due, and up to three gaps late it is likely out. One-chapter and stale works are left out.",
        estimate: true,
    },
    recent: {
        label: "Recently updated",
        note: "Updated on AO3 in the last 30 days. Newest update first.",
    },
    notice: {
        label: "Possible deletion notices",
        tab: "Deletion notices?",
        note: "A newer version looks like a notice: under half the chapters and under a fifth of the size of another version. rawr keeps every version. Newest first.",
    },
};
