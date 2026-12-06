import { useLayoutEffect } from "react";

/** Sets `data-<name>` on <body> while the component is mounted: the style sheet reads the page state there. Before
 * paint, so that the first frame already has the right layout. */
export function useBodyState(name: string, value: string): void {
    useLayoutEffect(() => {
        document.body.dataset[name] = value;
        return () => {
            delete document.body.dataset[name];
        };
    }, [name, value]);
}
