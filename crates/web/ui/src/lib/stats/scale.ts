// When a chart fits its scale to the works that match.

/** Below this share of the library, a chart fits its scale to the works that match, so that a small choice reads. */
const FIT_BELOW = 0.3;
/** Room over the largest match on a fitted scale, so that the ghost shows that the library runs on. */
const HEADROOM = 1.08;

export interface Scale {
    fitted: boolean;
    /** What the whole plot stands for. */
    top: number;
}

/** `most`: the largest match, or the matches' total; `whole`: the same for the library. */
export function scaleOf(most: number, whole: number): Scale {
    return most > 0 && most < whole * FIT_BELOW
        ? { fitted: true, top: most * HEADROOM }
        : { fitted: false, top: whole };
}
