// A summary's XHTML as plain text, for search. The server's sanitiser
// (rawr-xhtml) escapes `<` and `>` everywhere, attributes included, and
// writes `&`, `"` and no-break spaces as entities, so dropping the tags and
// reading the entities gives the exact text without a parser: this runs
// where there is no DOM.

const TAG = /<[^>]*>/g;
const ENTITY = /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi;
const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function character(code: number): string {
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

/** Each tag becomes a space, so that the last word of one paragraph and the first of the next stay apart. */
export function summaryText(xhtml: string): string {
    return xhtml
        .replace(TAG, " ")
        .replace(ENTITY, (_, decimal?: string, hex?: string, name?: string) =>
            decimal
                ? character(Number(decimal))
                : hex
                  ? character(Number.parseInt(hex, 16))
                  : NAMED[name!.toLowerCase()]!,
        );
}
