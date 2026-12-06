// What the UI works with: the core objects and adapters that main.tsx
// creates once. The UI reaches them through this interface and imports
// no adapter.

import type { Api } from "./api/client";
import type { Catalogue } from "./catalogue/catalogue";
import type { SummaryHtml } from "./catalogue/search";
import type { Day } from "./days";
import type { QueueSession } from "./queue/session";
import type { Router } from "./route";
import type { Scan } from "./scan";
import type { ChartLibrary } from "./stats/recount";
import type { ChartSelection } from "./stats/selection";
import type { Readable, Store } from "./store";
import type { Reads } from "./sync/reads";
import type { Sync } from "./sync/sync";
import type { ThemeSetting } from "./theme";
import type { Uploads } from "./upload";

/** A new version of the app, installed and waiting to take over. */
export interface AppUpdate {
    readyStore: Readable<boolean>;
    /** Lets the new version take over; the page reloads. */
    apply: () => void;
}

/** The browser storage that the app uses on this device, in bytes. */
export interface StorageUse {
    used: number;
    quota: number | null;
}

export interface AppContext {
    sync: Sync;
    reads: Reads;
    router: Router;
    session: QueueSession;
    /** Light or dark, as the reader chose on this device. */
    theme: ThemeSetting;
    catalogueStore: Readable<Catalogue | null>;
    /** The choices in the library charts on the Stats page. They last while the app is open. */
    chartSelection: Store<ChartSelection>;
    /** The library as the charts count it; `null` until the catalogue is built. */
    chartLibraryStore: Readable<ChartLibrary | null>;
    /** The reader's own calendar date. */
    todayStore: Readable<Day>;
    api: Api;
    scan: Scan;
    uploads: Uploads;
    update: AppUpdate;
    summaryHtml: SummaryHtml;
    /** Milliseconds since the epoch. */
    now: () => number;
    /** `null` where the browser does not say. */
    estimateStorage: () => Promise<StorageUse | null>;
    /** Deletes the library copy and the app's caches on this device, then reloads the page. */
    clearCache: () => Promise<void>;
}
