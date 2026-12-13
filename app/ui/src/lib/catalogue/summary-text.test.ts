import { describe, expect, it } from "vitest";
import { summaryText } from "./summary-text";

describe("the plain text of a summary", () => {
    it("keeps the words of each paragraph apart and drops the markup", () => {
        expect(summaryText('<p>One <em class="x">two</em></p><p>three<br/>four</p>')).toBe(" One  two   three four ");
    });

    it("reads the entities that the sanitiser writes", () => {
        expect(summaryText("A &amp; B &lt;3 &gt; &quot;C&quot;&#160;D&#xE9;")).toBe('A & B <3 > "C" Dé');
    });

    it("leaves an ampersand that starts no entity", () => {
        expect(summaryText("Tom & Jerry &nbsp;")).toBe("Tom & Jerry &nbsp;");
    });
});
