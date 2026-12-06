import { describe, expect, it } from "vitest";
import type { Rect } from "./treemap";
import { squarify } from "./treemap";

const EPSILON = 1e-9;

function overlap(a: Rect, b: Rect): number {
    const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return Math.max(0, across) * Math.max(0, down);
}

describe("squarify", () => {
    const values = [60, 60, 40, 30, 20, 20, 10];
    const width = 600;
    const height = 400;
    const rects = squarify(values, width, height);

    it("gives each value an area in proportion to it", () => {
        const scale = (width * height) / values.reduce((a, b) => a + b, 0);
        expect(rects).toHaveLength(values.length);
        rects.forEach((rect, index) => {
            expect(rect.width * rect.height).toBeCloseTo(values[index]! * scale, 6);
        });
    });

    it("keeps every rectangle inside the box, and no two on top of each other", () => {
        for (const rect of rects) {
            expect(rect.x).toBeGreaterThanOrEqual(-EPSILON);
            expect(rect.y).toBeGreaterThanOrEqual(-EPSILON);
            expect(rect.x + rect.width).toBeLessThanOrEqual(width + EPSILON);
            expect(rect.y + rect.height).toBeLessThanOrEqual(height + EPSILON);
        }
        for (const [index, rect] of rects.entries()) {
            for (const other of rects.slice(index + 1)) expect(overlap(rect, other)).toBeLessThan(EPSILON);
        }
    });
});
