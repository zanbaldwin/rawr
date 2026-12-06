import sprite from "@rawr/theme/icons.svg?url&no-inline";

export type IconName =
    | "bang"
    | "bookmark"
    | "check"
    | "down"
    | "ext"
    | "export"
    | "eye"
    | "import"
    | "left"
    | "minus"
    | "pending"
    | "refresh"
    | "search"
    | "send"
    | "series"
    | "sliders"
    | "up"
    | "x";

/** A symbol of the theme's sprite. Decorative: the control around it carries the words. */
export function Icon({ name }: { name: IconName }) {
    return (
        <svg aria-hidden="true">
            <use href={`${sprite}#i-${name}`} />
        </svg>
    );
}
