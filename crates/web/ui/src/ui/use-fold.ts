import { useEffect, useState } from "react";
import { MEDIUM, NARROW } from "./breakpoints";
import { useMediaQuery } from "./use-media-query";

/** A side sheet that folds into a rail: the filters beside the results, the line-up beside the comparison. Open on a
 * medium window, it lies over its neighbour. */
export type Fold = "open" | "folded";

/** A medium window starts folded; a wide one keeps the reader's last choice for it. `sheet`: the id of the sheet. */
export function useFold(sheet: string): [Fold, (fold: Fold) => void] {
    const medium = useMediaQuery(MEDIUM);
    const narrow = useMediaQuery(NARROW);
    const [wide, setWide] = useState<Fold>("open");
    const [small, setSmall] = useState<Fold>("folded");
    const [wasMedium, setWasMedium] = useState(medium);
    if (medium !== wasMedium) {
        setWasMedium(medium);
        setSmall("folded");
    }
    const fold = medium ? small : wide;

    const setFold = (next: Fold) => {
        if (medium) setSmall(next);
        else setWide(next);
        // On a phone the filters replace the results (the line-up does not fold there): start each at its top.
        if (narrow) window.scrollTo(0, 0);
    };

    // Over its neighbour, the sheet folds at a press anywhere else on the desk.
    useEffect(() => {
        if (!medium || narrow || fold !== "open") return;
        const onPress = (event: PointerEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest("main") && !target.closest(`#${sheet}`)) setSmall("folded");
        };
        document.addEventListener("pointerdown", onPress);
        return () => document.removeEventListener("pointerdown", onPress);
    }, [medium, narrow, fold, sheet]);

    return [fold, setFold];
}
