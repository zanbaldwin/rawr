import sprite from "@rawr/theme/icons.svg?url&no-inline";

type IconName =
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
    | "moon"
    | "pending"
    | "refresh"
    | "search"
    | "send"
    | "series"
    | "sliders"
    | "sun"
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
