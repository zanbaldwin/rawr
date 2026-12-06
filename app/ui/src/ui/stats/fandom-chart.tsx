import type { CSSProperties, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import type { PickChart } from "../../lib/stats/charts";
import { scaleOf } from "../../lib/stats/scale";
import type { ChartSelection } from "../../lib/stats/selection";
import { isPicked, pressPick } from "../../lib/stats/selection";
import type { Rect } from "../../lib/stats/treemap";
import { squarify } from "../../lib/stats/treemap";
import { formatNumber, tellingWords, withoutNotes } from "../../lib/wording";
import { ChartTable } from "./chart-table";
import type { ChangeSelection } from "./library";

interface Box {
    width: number;
    height: number;
}

/** The size of an element's content box, as it changes. */
function useBoxSize(ref: RefObject<HTMLElement | null>): Box | null {
    const [box, setBox] = useState<Box | null>(null);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => {
            if (!entry) return;
            const { width, height } = entry.contentRect;
            setBox((before) => (before?.width === width && before.height === height ? before : { width, height }));
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return box;
}

/** How wide a text is in the cells' type at `px` pixels. */
type Measure = (text: string, px: number) => number;

/** The width of a text in the page's sans-serif type, and the size of a rem, both in pixels. Made once: the canvas
 * that measures stays inside the function, out of React's state. */
function useMeasure(): { measure: Measure; rem: number } {
    const [type] = useState(() => {
        const root = getComputedStyle(document.documentElement);
        const context = document.createElement("canvas").getContext("2d");
        const family = root.getPropertyValue("--sans");
        const measure: Measure = (text, px) => {
            if (!context) return 0;
            context.font = `600 ${px}px ${family}`;
            return context.measureText(text).width;
        };
        return { measure, rem: Number.parseFloat(root.fontSize) };
    });
    return type;
}

const ARTICLES = new Set(["the", "a", "an"]);

/** A fandom's name in its cell: the short name, without its notes or a leading article. */
function cellName(label: string): string {
    const words = withoutNotes(label).split(" ");
    return words.length > 1 && ARTICLES.has(words[0]!.toLowerCase()) ? words.slice(1).join(" ") : words.join(" ");
}

/** Whole words on as many lines as fit; else the longest telling word, cut short with a full stop. */
function fitLabel(name: string, fits: (text: string) => boolean, maxLines: number): { text: string; cut: boolean } {
    const words = name.split(" ");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
        const longer = line ? `${line} ${word}` : word;
        if (fits(longer)) line = longer;
        else {
            if (line) lines.push(line);
            line = word;
        }
    }
    lines.push(line);
    if (lines.length <= maxLines && lines.every(fits)) return { text: name, cut: false };
    let word = tellingWords(name).reduce((a, b) => (b.length > a.length ? b : a), "");
    if (fits(word)) return { text: word, cut: false };
    while (word.length > 3 && !fits(`${word}.`)) word = word.slice(0, -1);
    return { text: `${word}.`, cut: true };
}

/** The size of a cell's type: `none` shows no words; `small` and `tiny` show the name alone. Without one, the name
 * and the count show in the full size. */
type TypeSize = "none" | "small" | "tiny";

/** The name that a cell has room for, and the size of its type. */
function cellLabel(name: string, { width, height }: Rect, measure: Measure, rem: number) {
    let size: TypeSize | undefined =
        width < 28 || height < 15 ? "none" : width < 76 || height < 36 ? "small" : undefined;
    const room = width - (size ? 9 : 14);
    const lines = height < (size ? 26 : 30) ? 1 : 2;
    const at = (scale: number) => (text: string) => measure(text, scale * rem) <= room;
    let label = fitLabel(name, at(size ? 0.6 : 0.7), lines);
    if (label.cut) {
        const smaller = fitLabel(name, at(size ? 0.5 : 0.6), lines);
        if (!smaller.cut || smaller.text.length > label.text.length) {
            label = smaller;
            size = size ? "tiny" : "small";
        }
    }
    return { text: label.text, size };
}

function percent(part: number, whole: number): string {
    return ((part / whole) * 100).toFixed(3);
}

/** The cells of the fandoms that have works, largest first, laid out on the library's counts. */
function layOut(chart: PickChart, library: Uint32Array, box: Box, measure: Measure, rem: number) {
    const cells = chart.bins
        .map((bin, index) => ({ bin, index }))
        .filter(({ index }) => library[index]! > 0)
        .sort((a, b) => library[b.index]! - library[a.index]!);
    const rects = squarify(
        cells.map(({ index }) => library[index]!),
        box.width,
        box.height,
    );
    return cells.map(({ bin, index }, at) => {
        const rect = rects[at]!;
        return {
            bin,
            index,
            place: {
                "--x": percent(rect.x, box.width),
                "--y": percent(rect.y, box.height),
                "--w": percent(rect.width, box.width),
                "--h": percent(rect.height, box.height),
            },
            ...cellLabel(cellName(bin.label), rect, measure, rem),
        };
    });
}

/** The laid-out cells, in a hook of their own so that the layout and its measuring are kept until the box or the
 * library changes, not redone for each new count. */
function useCells(menu: RefObject<HTMLElement | null>, chart: PickChart, library: Uint32Array) {
    const box = useBoxSize(menu);
    const { measure, rem } = useMeasure();
    return box ? layOut(chart, library, box, measure, rem) : [];
}

interface Props {
    chart: PickChart;
    /** By bin: the works that pass the other charts' choices. */
    matching: Uint32Array;
    /** By bin: the works in the library. */
    library: Uint32Array;
    selection: ChartSelection;
    change: ChangeSelection;
}

/** Fandoms: a squarified treemap of the library, so that the cells stay put while they fill. A cell fills from its foot
 * to the share of its works that the other choices leave. */
export function FandomChart({ chart, matching, library, selection, change }: Props) {
    const menu = useRef<HTMLMenuElement>(null);
    const cells = useCells(menu, chart, library);
    const { fitted, top } = scaleOf(Math.max(0, ...cells.map(({ index }) => matching[index]! / library[index]!)), 1);
    const withWorks = cells.filter(({ index }) => matching[index]! > 0).length;
    return (
        <figure id="by-fandom" aria-labelledby="by-fandom-title" data-scale={fitted ? "fitted" : "library"}>
            <figcaption>
                <h4 id="by-fandom-title">Fandoms</h4>
                <small>top 20 · a crossover counts in each</small>
                <output aria-live="off">
                    <data value={withWorks}>{formatNumber(withWorks)}</data> with works{fitted ? " · fill fitted" : ""}
                </output>
            </figcaption>
            <menu aria-label="Fandoms" ref={menu}>
                {cells.map(({ bin, index, place, text, size }) => (
                    <li
                        key={bin.title}
                        style={
                            { ...place, "--f": (matching[index]! / library[index]! / top).toFixed(3) } as CSSProperties
                        }
                    >
                        <button
                            type="button"
                            data-type-size={size}
                            aria-pressed={isPicked(selection, "fandom", bin)}
                            aria-label={`${bin.title}: ${formatNumber(matching[index]!)} of ${formatNumber(library[index]!)} works`}
                            onClick={() => change((current) => pressPick(current, "fandom", bin))}
                        >
                            <span>{text}</span>
                            <data value={matching[index]}>{formatNumber(matching[index]!)}</data>
                        </button>
                    </li>
                ))}
            </menu>
            <ChartTable
                head="Fandom"
                labels={chart.bins.map((bin) => bin.title)}
                matching={matching}
                library={library}
                chosen={(index) => isPicked(selection, "fandom", chart.bins[index]!)}
            />
        </figure>
    );
}
