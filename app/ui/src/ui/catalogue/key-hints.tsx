/** The keys, under the cards. */
export function KeyHints({ id }: { id: string }) {
    return (
        <p id={id}>
            <span>
                <kbd>J</kbd>
                <kbd>K</kbd> next and previous card
            </span>
            <span>
                <kbd>Enter</kbd> open
            </span>
            <span>
                <kbd>C</kbd> consider
            </span>
            <span>
                <kbd>H</kbd> hide
            </span>
            <span>
                <kbd>/</kbd> search
            </span>
            <span>
                <kbd>F</kbd> filters
            </span>
        </p>
    );
}
