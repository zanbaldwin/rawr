import { useState } from "react";
import { catalogueHash } from "../../lib/catalogue/catalogue-url";
import type { CatalogueState } from "../../lib/catalogue/query";
import type { FandomMeasure, Health, WatchKey } from "../../lib/health/health";
import { FANDOM_MEASURES, WATCH_KEYS } from "../../lib/health/health";
import { formatBytes, formatCompact, formatNumber, plural, shortFandom } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { shareStyle } from "../share";
import { StaleYears } from "./bar-charts";
import { ScanCard } from "./scan-card";

/** Opens the catalogue with a state, and the entry of a work over it. */
export type Jump = (state: CatalogueState, work?: number) => void;

/** Index cards in the well under the sheet. Every bar and row opens its works in the catalogue. */
export function HealthSection({ health }: { health: Health }) {
    const { router } = useApp();
    const jump: Jump = (state, work) => router.navigate(catalogueHash(state, work ?? null));
    return (
        <section id="health" aria-labelledby="health-title">
            <header>
                <h3 id="health-title">Health</h3>
                <p>
                    Select a bar or a row to see its works in the catalogue. These figures count the whole archive,
                    hidden works too.
                </p>
            </header>
            <ScanCard />
            <Watch watch={health.watch} onJump={jump} />
            <section id="backend" aria-labelledby="backend-title">
                <h4 id="backend-title">Checks that need backend work</h4>
                <ul>
                    <li>
                        <strong>File missing from disk</strong>
                        <mark data-status="backend">Needs backend</mark>
                        <small>The index does not check that each version’s file is still on disk.</small>
                    </li>
                </ul>
            </section>
            <Churn churn={health.churn} onJump={jump} />
            <StaleYears stale={health.stale} onJump={jump} />
            <ByFandom byFandom={health.byFandom} onJump={jump} />
        </section>
    );
}

const WATCH_TEXT: Readonly<Record<WatchKey, { label: string; note: string }>> = {
    likely: { label: "Likely updated since archived", note: "an estimate from each work’s own release cadence" },
    recent: { label: "Updated on AO3 in the last 30 days", note: "by the date in your copy" },
};

function Watch({ watch, onJump }: { watch: Health["watch"]; onJump: Jump }) {
    return (
        <section id="watch" aria-labelledby="watch-title">
            <h4 id="watch-title">Changes and estimates</h4>
            <menu aria-label="Changes and estimates">
                {WATCH_KEYS.map((key) => (
                    <li key={key}>
                        <button type="button" onClick={() => onJump(watch[key].state)}>
                            <span>{WATCH_TEXT[key].label}</span>
                            <small>{WATCH_TEXT[key].note}</small>
                            <data value={watch[key].count}>{formatNumber(watch[key].count)}</data>
                            <Icon name="left" />
                        </button>
                    </li>
                ))}
            </menu>
            <p>
                The estimate uses only each work’s own dates: its average gap between chapters says when the next one
                was due.
            </p>
        </section>
    );
}

function Churn({ churn, onJump }: { churn: Health["churn"]; onJump: Jump }) {
    const { bars, several } = churn;
    const most = Math.max(1, ...bars.map((bar) => bar.count));
    return (
        <figure id="churn" aria-labelledby="churn-title">
            <figcaption>
                <h4 id="churn-title">Version churn</h4>
                <small>versions held for each work</small>
            </figcaption>
            <menu aria-label="Works by number of versions">
                {bars.map(({ value, count, state }) => (
                    <li key={value.key} style={shareStyle(count, most)}>
                        <button
                            type="button"
                            aria-label={`${value.label}: ${plural(count, "work")}`}
                            onClick={() => onJump(state)}
                        >
                            <span>{value.label}</span>
                            <span />
                            <data value={count}>{formatNumber(count)}</data>
                        </button>
                    </li>
                ))}
            </menu>
            <p>
                {plural(several, "work")} {several === 1 ? "has" : "have"} more than one version.
            </p>
        </figure>
    );
}

interface MeasureText {
    label: string;
    /** What the amounts are of, when the label does not say. */
    note: string | null;
    /** For the value column. */
    short: (amount: number) => string;
    /** For the row's name. */
    full: (amount: number) => string;
}

const MEASURE_TEXT: Readonly<Record<FandomMeasure, MeasureText>> = {
    works: { label: "Works", note: null, short: formatNumber, full: (amount) => plural(amount, "work") },
    words: {
        label: "Words",
        note: "best versions",
        short: formatCompact,
        full: (amount) => plural(amount, "word"),
    },
    chapters: {
        label: "Chapters",
        note: "best versions",
        short: formatNumber,
        full: (amount) => plural(amount, "chapter"),
    },
    tags: {
        label: "Tags",
        note: "different tags",
        short: formatNumber,
        full: (amount) => plural(amount, "different tag"),
    },
    storage: { label: "Storage", note: "best versions, decompressed", short: formatBytes, full: formatBytes },
};

function ByFandom({ byFandom, onJump }: { byFandom: Health["byFandom"]; onJump: Jump }) {
    const [measure, setMeasure] = useState<FandomMeasure>("works");
    const text = MEASURE_TEXT[measure];
    const rows = byFandom[measure];
    const most = Math.max(1, ...rows.map((row) => row.amount));
    return (
        <figure id="per-fandom" aria-labelledby="per-fandom-title">
            <figcaption>
                <h4 id="per-fandom-title">{text.label} by fandom</h4>
                <small>{text.note ? `${text.note} · ` : ""}each work under its first fandom</small>
                <menu aria-label="Measure">
                    {FANDOM_MEASURES.map((key) => (
                        <li key={key}>
                            <button type="button" aria-pressed={measure === key} onClick={() => setMeasure(key)}>
                                {MEASURE_TEXT[key].label}
                            </button>
                        </li>
                    ))}
                </menu>
            </figcaption>
            <menu aria-label={`${text.label} by fandom`}>
                {rows.map(({ fandoms, amount, state }) => {
                    const name = fandoms.length === 1 ? fandoms[0]! : `${formatNumber(fandoms.length)} other fandoms`;
                    return (
                        <li key={name} style={shareStyle(amount, most)}>
                            <button
                                type="button"
                                aria-label={`${name}: ${text.full(amount)}`}
                                onClick={() => onJump(state)}
                            >
                                <span>{fandoms.length === 1 ? shortFandom(name) : name}</span>
                                <span />
                                <data value={amount}>{text.short(amount)}</data>
                            </button>
                        </li>
                    );
                })}
            </menu>
        </figure>
    );
}
