import type { CSSProperties } from "react";

/** The `--n` custom property of a share bar: `part` against `whole`, from 0 to 1. */
export function shareStyle(part: number, whole: number): CSSProperties {
    return { "--n": whole > 0 ? (part / whole).toFixed(3) : 0 } as CSSProperties;
}

/** A share bar over its ghost: `--n` for `part` and `--g` for `ghost`, both against `whole`. */
export function ghostStyle(part: number, ghost: number, whole: number): CSSProperties {
    return { ...shareStyle(part, whole), "--g": whole > 0 ? (ghost / whole).toFixed(3) : 0 } as CSSProperties;
}
