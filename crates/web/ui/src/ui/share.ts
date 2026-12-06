import type { CSSProperties } from "react";

/** The `--n` custom property of a share bar: `part` against `whole`, from 0 to 1. */
export function shareStyle(part: number, whole: number): CSSProperties {
    return { "--n": whole > 0 ? (part / whole).toFixed(3) : 0 } as CSSProperties;
}
