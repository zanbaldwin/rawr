// The `TextOf` adapter: a summary's XHTML through the browser's own parser.

import type { TextOf } from "../catalogue/search";

const parser = new DOMParser();

/** Joins the text nodes with spaces, so that the last word of one paragraph and the first of the next stay apart. */
export const textOf: TextOf = (html) => {
    const body = parser.parseFromString(html, "text/html").body;
    const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    while (walker.nextNode()) parts.push(walker.currentNode.nodeValue ?? "");
    return parts.join(" ");
};
