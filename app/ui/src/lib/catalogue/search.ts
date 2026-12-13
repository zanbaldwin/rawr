// Text search over the whole library in memory. Each search word must
// start a word in one field; the field it starts a word in sets its weight.

import type { Csr, Library } from "../library/library";

/** The plain text of an XHTML fragment. The adapter in `platform/` uses a real HTML parser. */
export type TextOf = (html: string) => string;

/** A summary's XHTML with each search match marked and every link opening in a new tab. The adapter in `platform/`
 * uses a real HTML parser. */
export type SummaryHtml = (html: string, terms: readonly string[]) => string;

const MARKS = /\p{M}/gu;
const SEPARATORS = /[^\p{L}\p{N}]+/gu;
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/** Case and diacritics folded away; each run of other characters becomes one space. */
export function normalise(text: string): string {
    return text.normalize("NFD").replace(MARKS, "").toLowerCase().replace(SEPARATORS, " ");
}

/** The unique words of a query, normalised, in the order typed. */
export function searchTerms(query: string): string[] {
    return [...new Set(normalise(query).split(" ").filter(Boolean))];
}

/** Each work's searchable text, normalised and padded with a space at each end,
 * so that `includes(" " + term)` finds a term at the start of any word. */
export interface SearchFields {
    title: string[];
    /** "username pseudonym" of every author, or "anonymous". */
    authors: string[];
    /** Tags, fandoms and series names. */
    tags: string[];
    summary: string[];
}

const WEIGHT = { title: 10, authors: 8, tags: 4, summary: 2 } as const;
/** Extra for a query of several words that appears as a phrase in the title. */
const PHRASE = 6;

export function buildSearchFields(library: Library, textOf: TextOf): SearchFields {
    const authors = library.dict.authorsSearch.map(normalise);
    const tags = library.dict.tags.map(normalise);
    const fandoms = library.dict.fandoms.map(normalise);
    const series = library.dict.series.map((entry) => normalise(entry.name));
    const pad = (text: string) => ` ${text} `;
    const names = (csr: Csr, dictionary: readonly string[], row: number) =>
        Array.from(csr.values.subarray(csr.offsets[row]!, csr.offsets[row + 1]!), (value) => dictionary[value]!);
    const fields: SearchFields = { title: [], authors: [], tags: [], summary: [] };
    for (let row = 0; row < library.count; row++) {
        const byline = names(library.authors, authors, row);
        const seriesNames = Array.from(
            library.series.series.subarray(library.series.offsets[row]!, library.series.offsets[row + 1]!),
            (value) => series[value]!,
        );
        const summary = library.summary[row];
        fields.title.push(pad(normalise(library.title[row]!)));
        fields.authors.push(pad(byline.length > 0 ? byline.join(" ") : "anonymous"));
        fields.tags.push(
            pad([...names(library.tags, tags, row), ...names(library.fandoms, fandoms, row), ...seriesNames].join(" ")),
        );
        fields.summary.push(pad(summary ? normalise(textOf(summary)) : ""));
    }
    return fields;
}

/** True when each of `before` starts one of `after`: then every work that `after` matches, `before` matched. */
export function narrows(before: readonly string[], after: readonly string[]): boolean {
    return before.every((term) => after.some((next) => next.startsWith(term)));
}

/** Each work's score for `terms`: 0 when some term starts no word in any field. With `within`, the scores of terms
 * that `terms` narrows, only the works it matched are searched. */
export function search(fields: SearchFields, terms: readonly string[], within: Uint32Array | null = null): Uint32Array {
    const count = fields.title.length;
    const scores = new Uint32Array(count);
    const starts = terms.map((term) => ` ${term}`);
    const phrase = terms.length > 1 ? ` ${terms.join(" ")}` : null;
    for (let row = 0; row < count; row++) {
        if (within !== null && within[row] === 0) continue;
        const title = fields.title[row]!;
        let score = 0;
        for (const start of starts) {
            const best = title.includes(start)
                ? WEIGHT.title
                : fields.authors[row]!.includes(start)
                  ? WEIGHT.authors
                  : fields.tags[row]!.includes(start)
                    ? WEIGHT.tags
                    : fields.summary[row]!.includes(start)
                      ? WEIGHT.summary
                      : 0;
            if (best === 0) {
                score = 0;
                break;
            }
            score += best;
        }
        if (score > 0 && phrase !== null && title.includes(phrase)) score += PHRASE;
        scores[row] = score;
    }
    return scores;
}

interface Segment {
    text: string;
    match: boolean;
}

/** Splits `text` into the parts that match a term at the start of a word and the parts between,
 * with the original characters kept. The longest term wins where several match. */
export function highlight(text: string, terms: readonly string[]): Segment[] {
    if (terms.length === 0) return text === "" ? [] : [{ text, match: false }];
    // Fold one character at a time and remember where each folded code
    // unit came from, so that a match in the folded text maps back.
    let folded = "";
    const origin: number[] = [];
    const inWord: boolean[] = [];
    let at = 0;
    for (const character of text) {
        for (const piece of character.normalize("NFD").replace(MARKS, "").toLowerCase()) {
            const word = WORD_CHARACTER.test(piece);
            for (let unit = 0; unit < piece.length; unit++) {
                origin.push(at);
                inWord.push(word);
            }
            folded += piece;
        }
        at += character.length;
    }
    origin.push(text.length);

    const longestFirst = [...terms].sort((a, b) => b.length - a.length);
    const segments: Segment[] = [];
    let plainFrom = 0;
    let position = 0;
    while (position < folded.length) {
        const term =
            position === 0 || !inWord[position - 1]
                ? longestFirst.find((candidate) => folded.startsWith(candidate, position))
                : undefined;
        if (term === undefined) {
            position++;
            continue;
        }
        const start = origin[position]!;
        const end = origin[position + term.length]!;
        if (start > plainFrom) segments.push({ text: text.slice(plainFrom, start), match: false });
        segments.push({ text: text.slice(start, end), match: true });
        plainFrom = end;
        position += term.length;
    }
    if (plainFrom < text.length) segments.push({ text: text.slice(plainFrom), match: false });
    return segments;
}
