// Display formatting. Intl only — no date/number dependencies. A `Day` is
// a UTC midnight, so every date format uses the UTC time zone.

import type { AuthorEntry } from "@rawr/types/AuthorEntry";
import type { CodeLabel } from "@rawr/types/CodeLabel";
import type { ExportResponse } from "@rawr/types/ExportResponse";
import type { UploadOutcome } from "@rawr/types/UploadOutcome";
import type { ApiFailure, ApiResult } from "./api/client";
import type { Cadence } from "./catalogue/cadence";
import type { RangeKind } from "./catalogue/facets";
import type { Range } from "./catalogue/query";
import type { Status } from "./catalogue/work-states";
import type { Day } from "./days";
import { assertNever } from "./result";
import type { Upload } from "./upload";

const DAY_MS = 86_400_000;
const NUMBER = new Intl.NumberFormat();
const COMPACT = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const DATE = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const LONG_DATE = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
});
const DATE_IN_YEAR = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", timeZone: "UTC" });
const LONG_MONTH = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", timeZone: "UTC" });
/** In the reader's own time zone, for a moment rather than a calendar day. */
const MOMENT = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "short" });
const CLOCK = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function dateOf(day: Day): Date {
    return new Date(day * DAY_MS);
}

export function formatNumber(value: number): string {
    return NUMBER.format(value);
}

/** "950", "12.3K", "4.1M": for a column too narrow for the whole number. */
export function formatCompact(value: number): string {
    return COMPACT.format(value);
}

/** "1 work", "2,400 works". */
export function plural(count: number, one: string, many = `${one}s`): string {
    return `${formatNumber(count)} ${count === 1 ? one : many}`;
}

export function formatBytes(bytes: number): string {
    if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(2)} GiB`;
    if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(1)} MiB`;
    if (bytes >= 1 << 10) return `${(bytes / (1 << 10)).toFixed(1)} KiB`;
    return `${bytes} B`;
}

/** `3/10`, `3/?`, `1/1`. */
export function formatChapters(written: number, total: number | null): string {
    return `${formatNumber(written)}/${total === null ? "?" : formatNumber(total)}`;
}

export function formatDay(day: Day): string {
    return DATE.format(dateOf(day));
}

export function formatLongDay(day: Day): string {
    return LONG_DATE.format(dateOf(day));
}

/** The date without its year when it falls in the same year as today. */
function formatNearDay(day: Day, today: Day): string {
    const sameYear = dateOf(day).getUTCFullYear() === dateOf(today).getUTCFullYear();
    return (sameYear ? DATE_IN_YEAR : DATE).format(dateOf(day));
}

export function formatMonth(day: Day): string {
    return MONTH.format(dateOf(day));
}

/** "June 2024". */
export function formatLongMonth(day: Day): string {
    return LONG_MONTH.format(dateOf(day));
}

export function formatYear(day: Day): string {
    return String(dateOf(day).getUTCFullYear());
}

/** Unix seconds → the reader's own date and time. */
export function formatMoment(unixSeconds: number): string {
    return MOMENT.format(new Date(unixSeconds * 1000));
}

/** Unix seconds → the reader's own time of day. */
export function formatClock(unixSeconds: number): string {
    return CLOCK.format(new Date(unixSeconds * 1000));
}

/** "12 s", "4 min 23 s", "1 h 5 min". */
export function formatDuration(seconds: number): string {
    const whole = Math.max(0, Math.round(seconds));
    if (whole < 60) return `${whole} s`;
    if (whole < 3_600) return `${Math.floor(whole / 60)} min ${whole % 60} s`;
    return `${Math.floor(whole / 3_600)} h ${Math.floor((whole % 3_600) / 60)} min`;
}

/** "today", "12 days ago", "3 months ago", "2 years ago". */
export function formatDaysAgo(day: Day, today: Day): string {
    const days = today - day;
    if (days < 1) return "today";
    if (days < 45) return `${plural(days, "day")} ago`;
    if (days < 365) return `${plural(Math.round(days / 30.4), "month")} ago`;
    return `${plural(Math.floor(days / 365.25), "year")} ago`;
}

export const WORDS_A_MINUTE = 250;

/** At 250 words a minute: "about 12 min", "about 3 h 20 min", "about 41 h". */
export function formatReadingTime(words: number): string {
    const minutes = Math.max(1, Math.round(words / WORDS_A_MINUTE));
    if (minutes < 60) return `about ${minutes} min`;
    if (minutes < 600) {
        const rounded = Math.round(minutes / 10) * 10;
        const rest = rounded % 60;
        return `about ${Math.floor(rounded / 60)} h${rest ? ` ${rest} min` : ""}`;
    }
    return `about ${Math.round(minutes / 60)} h`;
}

/** An average gap between chapters: "every day or so", "every ~3 days"; without the tilde when not `approximate`. */
export function formatGap(gap: number, approximate = true): string {
    const about = approximate ? "~" : "";
    if (gap < 1.5) return "every day or so";
    if (gap < 10) return `every ${about}${plural(Math.round(gap), "day")}`;
    if (gap < 60) return `every ${about}${plural(Math.round(gap / 7), "week")}`;
    return `every ${about}${plural(Math.round(gap / 30.4), "month")}`;
}

/** A card's estimate: "every ~2 weeks · due 14 Mar", or how many chapters it is overdue. */
export function describeCadence(cadence: Cadence, today: Day): string {
    const when =
        cadence.overdue > 1 ? `${cadence.overdue} chapters overdue` : `due ${formatNearDay(cadence.due, today)}`;
    return `${formatGap(cadence.gap)} · ${when}`;
}

function isFirstOfYear(day: Day): boolean {
    return dateOf(day).getUTCMonth() === 0 && dateOf(day).getUTCDate() === 1;
}

/** A range as an applied filter says it: "2,000 to under 20,000 words", "2015 to 2017", "March 2024", "from 3 Jan 2024". */
export function formatRange(kind: RangeKind, range: Range): string {
    const { from, to } = range;
    switch (kind) {
        case "words":
            if (from !== undefined && to !== undefined) {
                return `${formatNumber(from)} to under ${formatNumber(to)} words`;
            }
            return from !== undefined ? `at least ${formatNumber(from)} words` : `under ${formatNumber(to!)} words`;
        case "days": {
            if (from === undefined) return `before ${formatDay(to!)}`;
            if (to === undefined) return `from ${formatDay(from)}`;
            if (isFirstOfYear(from) && isFirstOfYear(to)) {
                const first = dateOf(from).getUTCFullYear();
                const last = dateOf(to).getUTCFullYear() - 1;
                return first === last ? String(first) : `${first} to ${last}`;
            }
            const start = dateOf(from);
            const nextMonth = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1) / DAY_MS;
            if (start.getUTCDate() === 1 && to === nextMonth) return LONG_MONTH.format(start);
            return `${formatDay(from)} to ${formatDay(to - 1)}`;
        }
        default:
            return assertNever(kind);
    }
}

/** Unix seconds → "3 hours ago" / "yesterday". */
export function formatAge(unixSeconds: number, nowMs: number): string {
    const seconds = Math.round(unixSeconds - nowMs / 1000);
    const abs = Math.abs(seconds);
    if (abs < 60) return RELATIVE.format(Math.trunc(seconds), "second");
    if (abs < 3_600) return RELATIVE.format(Math.trunc(seconds / 60), "minute");
    if (abs < 86_400) return RELATIVE.format(Math.trunc(seconds / 3_600), "hour");
    return RELATIVE.format(Math.trunc(seconds / 86_400), "day");
}

/** "pseud (username)", or the username alone. */
export function authorName(author: AuthorEntry): string {
    return author.p ? `${author.p} (${author.u})` : author.u;
}

/** "Good Omens - Neil Gaiman & Terry Pratchett" → "Good Omens". */
export function shortFandom(name: string): string {
    const end = name.indexOf(" - ");
    return end < 0 ? name : name.slice(0, end);
}

/** Each fandom short, once: two fandoms can share a short name. */
export function shortFandoms(names: readonly string[]): string[] {
    return [...new Set(names.map(shortFandom))];
}

/** A work's status where room is short: the card's typed line and the comparison. */
export const STATUS_SHORT: Readonly<Record<Status, string>> = {
    complete: "Complete",
    progress: "WIP",
    stale: "Stale WIP",
};

/** A work's status on the entry's stamp. */
export const STATUS_STAMP: Readonly<Record<Status, string>> = {
    complete: "Complete",
    progress: "In progress",
    stale: "Stale WIP",
};

/** A work's status in full: the status filter. */
export const STATUS_LONG: Readonly<Record<Status, string>> = {
    complete: "Complete",
    progress: "In progress",
    stale: "Stale work in progress",
};

const RATING_WORDS = new Map([
    ["G", "General"],
    ["T", "Teen"],
    ["M", "Mature"],
    ["E", "Explicit"],
    ["N", "Not rated"],
]);

/** A rating in one short word; the index's own label for any other code. */
export function ratingWord(rating: CodeLabel): string {
    return RATING_WORDS.get(rating.short) ?? rating.label;
}

const WARNING_WORDS = new Map([
    ["chose-not-to-warn", "CNTW"],
    ["violence", "Graphic violence"],
    ["death", "Major character death"],
    ["underage", "Underage"],
    ["noncon", "Non-con"],
]);

/** A warning as a card's slip says it; the index's own label for any other code. */
export function warningWord(warning: CodeLabel): string {
    return WARNING_WORDS.get(warning.short) ?? warning.label;
}

const STOP_WORDS = new Set(["the", "a", "an", "and", "of", "les", "le", "la", "in"]);

/** A drawer's call mark: four letters of the first telling word, then three of the creator's name, of the title's
 * last telling word, or of a bracketed note. "Good Omens - Neil Gaiman & Terry Pratchett" → "GOOD·PRA". */
export function callMark(fandom: string): string {
    const note = /\(([^)]*)\)/.exec(fandom)?.[1] ?? "";
    const [title = fandom, creator = ""] = withoutNotes(fandom).split(" - ");
    const words = wordsOf(title);
    const telling = tellingWords(title);
    const first = telling[0] ?? words.find((word) => !STOP_WORDS.has(word.toLowerCase())) ?? words[0] ?? title;
    const names = creator === "" ? telling.slice(1) : wordsOf(creator).filter(hasLetter);
    const second = names[names.length - 1] ?? wordsOf(note).find(hasLetter);
    const mark = second === undefined ? first.slice(0, 4) : `${first.slice(0, 4)}·${second.slice(0, 3)}`;
    return mark.toUpperCase();
}

/** A fandom's name without its bracketed notes: "Warrior Nun (TV)" → "Warrior Nun". */
export function withoutNotes(fandom: string): string {
    return fandom
        .replace(/\([^)]*\)/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** The words that tell a name apart: no stop words, no punctuation, no bare numbers. */
export function tellingWords(text: string): string[] {
    return wordsOf(text).filter((word) => hasLetter(word) && !STOP_WORDS.has(word.toLowerCase()));
}

function wordsOf(text: string): string[] {
    return text
        .split(/[\s&:/]+/)
        .map((part) => part.replace(/[^\p{L}\p{N}]/gu, ""))
        .filter((part) => part !== "");
}

function hasLetter(word: string): boolean {
    return /\p{L}/u.test(word);
}

/** The title of a control that is off because the server does not answer. */
export const NEEDS_SERVER = "Needs the library server";

/** Why a request to the server did not succeed. */
export function describeFailure(failure: ApiFailure): string {
    switch (failure.kind) {
        case "error":
            return failure.message;
        case "offline":
            return "the library server isn’t answering";
        default:
            return assertNever(failure);
    }
}

export function describeExport(result: ApiResult<ExportResponse>): string {
    if (result.kind !== "ok") return `Couldn’t export: ${describeFailure(result)}.`;
    const { dry_run, target, path } = result.value;
    return dry_run ? `Dry run: would export to ${target}: ${path}` : `Exported to ${target}: ${path}`;
}

const OUTCOME_WORDS: Readonly<Record<UploadOutcome["status"], string>> = {
    added: "Added",
    upgraded: "Upgraded",
    unchanged: "Already held",
    outdated: "Older copy",
    failed: "Failed",
};

/** What became of an uploaded file, as its stamp says it. */
export function uploadOutcomeWord(status: UploadOutcome["status"]): string {
    return OUTCOME_WORDS[status];
}

/** Once every upload has ended: "3 files: 2 added, 1 already held." A failed request counts as failed. */
export function describeUploads(uploads: readonly Upload[]): string {
    const counts = new Map<string, number>();
    for (const { state } of uploads) {
        const word = uploadOutcomeWord(state.kind === "done" ? state.outcome.status : "failed");
        counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    const parts = [...counts].map(([word, count]) => `${formatNumber(count)} ${word.toLowerCase()}`);
    return `${plural(uploads.length, "file")}: ${parts.join(", ")}.`;
}
