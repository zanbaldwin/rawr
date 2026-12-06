import type { Work } from "../../lib/catalogue/work";
import { authorName } from "../../lib/wording";
import { Few } from "../catalogue/few";

/** "by" and the first two creators, or Anonymous. */
export function Byline({ work }: { work: Work }) {
    return (
        <>
            by{" "}
            {work.authors.length > 0 ? (
                <Few names={work.authors.map(authorName)} limit={2} separator=", " terms={[]} />
            ) : (
                "Anonymous"
            )}
        </>
    );
}
