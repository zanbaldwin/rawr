// What the UI works with: the core objects and adapters that main.tsx
// creates once. The UI reaches them through this interface and imports
// no adapter.

import type { Api } from "./api/client";
import type { Catalogue } from "./catalogue/catalogue";
import type { SummaryHtml } from "./catalogue/search";
import type { Day } from "./days";
import type { QueueSession } from "./queue/session";
import type { Router } from "./route";
import type { Readable } from "./store";
import type { Reads } from "./sync/reads";
import type { Sync } from "./sync/sync";

/** A new version of the app, installed and waiting to take over. */
export interface AppUpdate {
    readyStore: Readable<boolean>;
    /** Lets the new version take over; the page reloads. */
    apply: () => void;
}

export interface AppContext {
    sync: Sync;
    reads: Reads;
    router: Router;
    session: QueueSession;
    catalogueStore: Readable<Catalogue | null>;
    /** The reader's own calendar date. */
    todayStore: Readable<Day>;
    api: Api;
    update: AppUpdate;
    summaryHtml: SummaryHtml;
    /** Milliseconds since the epoch. */
    now: () => number;
}
