/** The text field a key was pressed in, if any: letter keys there type, not command. */
export function textFieldOf(target: EventTarget | null): Element | null {
    return target instanceof Element ? target.closest("input, textarea, select") : null;
}
