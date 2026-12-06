import { highlight } from "../lib/catalogue/search";

/** Text with each search match in highlighter ink. */
export function Highlight({ text, terms }: { text: string; terms: readonly string[] }) {
    return highlight(text, terms).map((segment, index) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: the segments of one text never move.
        segment.match ? <b key={index}>{segment.text}</b> : segment.text,
    );
}
