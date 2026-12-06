// The squarified treemap (Bruls, Huizing and van Wijk, 2000): rectangles
// with areas in proportion to their values, laid in strips that keep each
// rectangle as near to a square as the order of the values allows.

export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The worst aspect ratio in a strip of `areas` along a side of length `side`. */
function worst(areas: readonly number[], side: number): number {
    const sum = areas.reduce((a, b) => a + b, 0);
    const largest = Math.max(...areas);
    const smallest = Math.min(...areas);
    return Math.max((side * side * largest) / (sum * sum), (sum * sum) / (side * side * smallest));
}

/** `values`: each above 0, largest first. The rectangles fill the `width` × `height` box, in the order of the
 * values. */
export function squarify(values: readonly number[], width: number, height: number): Rect[] {
    const total = values.reduce((a, b) => a + b, 0);
    const scale = (width * height) / total;
    const rects: Rect[] = [];
    // The part of the box that is still free.
    const free: Rect = { x: 0, y: 0, width, height };
    let strip: number[] = [];

    // A strip runs along the free part's shorter side, and takes its share of the longer one.
    const lay = () => {
        const sum = strip.reduce((a, b) => a + b, 0);
        if (free.width >= free.height) {
            const across = sum / free.height;
            let y = free.y;
            for (const area of strip) {
                rects.push({ x: free.x, y, width: across, height: area / across });
                y += area / across;
            }
            free.x += across;
            free.width -= across;
        } else {
            const across = sum / free.width;
            let x = free.x;
            for (const area of strip) {
                rects.push({ x, y: free.y, width: area / across, height: across });
                x += area / across;
            }
            free.y += across;
            free.height -= across;
        }
        strip = [];
    };

    for (let index = 0; index < values.length; ) {
        const area = values[index]! * scale;
        const side = Math.min(free.width, free.height);
        if (strip.length === 0 || worst([...strip, area], side) <= worst(strip, side)) {
            strip.push(area);
            index++;
        } else {
            lay();
        }
    }
    if (strip.length > 0) lay();
    return rects;
}
