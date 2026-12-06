// The `todayStore` adapter: the reader's calendar date, checked each
// minute and whenever the page comes back to the foreground.

import type { Day } from "../days";
import { localToday } from "../days";
import type { Readable } from "../store";
import { createStore } from "../store";

const CHECK_MS = 60_000;

export function createTodayStore(): Readable<Day> {
    const store = createStore(localToday(new Date()));
    const check = () => store.set(localToday(new Date()));
    setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return store;
}
