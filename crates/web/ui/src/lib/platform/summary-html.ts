// The `SummaryHtml` adapter: a summary's XHTML through the browser's own
// parser, with the search matches wrapped in <b>.

import type { SummaryHtml } from "../catalogue/search";
import { highlight } from "../catalogue/search";

const parser = new DOMParser();

export const summaryHtml: SummaryHtml = (html, terms) => {
    const page = parser.parseFromString(html, "text/html");
    for (const link of page.body.querySelectorAll("a[href]")) {
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
    }
    if (terms.length === 0) return page.body.innerHTML;
    const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    for (const text of texts) {
        const segments = highlight(text.data, terms);
        if (!segments.some((segment) => segment.match)) continue;
        text.replaceWith(
            ...segments.map((segment) => {
                if (!segment.match) return segment.text;
                const match = page.createElement("b");
                match.textContent = segment.text;
                return match;
            }),
        );
    }
    return page.body.innerHTML;
};
