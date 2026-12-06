// Wiring only: create the adapters and the core objects once, and give
// them to the UI.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./assets/app.css";
import { createApi } from "./lib/api/client";
import type { AppContext } from "./lib/app";
import { createCatalogueStore } from "./lib/catalogue/catalogue-store";
import type { Fetch } from "./lib/fetch";
import { clearCache, estimateStorage } from "./lib/platform/device-storage";
import { createCache } from "./lib/platform/indexeddb";
import { createPwa } from "./lib/platform/pwa";
import { createHashRouter } from "./lib/platform/router";
import { createSessionValueStore } from "./lib/platform/session-storage";
import { summaryHtml } from "./lib/platform/summary-html";
import { attachSyncTriggers } from "./lib/platform/sync-triggers";
import { textOf } from "./lib/platform/text-of";
import { followColourScheme } from "./lib/platform/theme";
import { createTodayStore } from "./lib/platform/today";
import { uploadFile } from "./lib/platform/upload";
import { createSession } from "./lib/queue/session";
import { createScan } from "./lib/scan";
import { createChartLibraryStore } from "./lib/stats/chart-library-store";
import { NO_CHART_SELECTION } from "./lib/stats/selection";
import { createStore } from "./lib/store";
import { createReads, followSync } from "./lib/sync/reads";
import { createSync } from "./lib/sync/sync";
import { createUploads } from "./lib/upload";
import { App } from "./ui/app";
import { AppProvider } from "./ui/app-context";

followColourScheme();

const fetchImpl: Fetch = (url, init) => fetch(url, init);
const now = () => Date.now();
const cache = createCache();
const sync = createSync({ fetchImpl, cache, now, timeout: (ms) => AbortSignal.timeout(ms) });
const reads = createReads({ fetchImpl, cache });
const todayStore = createTodayStore();
const session = createSession(createSessionValueStore());
const catalogueStore = createCatalogueStore({
    libraryStore: sync.libraryStore,
    readsStore: reads.readsStore,
    todayStore,
    textOf,
    // After the next paint, so that the page shows before a large library is prepared.
    defer: (task) => requestAnimationFrame(() => setTimeout(task, 0)),
});
catalogueStore.subscribe(() => {
    const catalogue = catalogueStore.get();
    if (catalogue) session.retain((id) => catalogue.rows.has(id));
});

const api = createApi(fetchImpl);
// New works reach the catalogue through a normal sync.
const refresh = () => void sync.refresh();

const app: AppContext = {
    sync,
    reads,
    router: createHashRouter(),
    session,
    catalogueStore,
    chartSelection: createStore(NO_CHART_SELECTION),
    chartLibraryStore: createChartLibraryStore(catalogueStore, session.sessionStore),
    todayStore,
    api,
    scan: createScan({ api, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), onChanged: refresh }),
    uploads: createUploads({ uploadFile, onChanged: refresh }),
    update: createPwa(sync),
    summaryHtml,
    now,
    estimateStorage,
    clearCache: () => clearCache(sync),
};

attachSyncTriggers(sync);
followSync(reads, sync.syncStore);
void reads.boot();
void sync.boot();

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
    <StrictMode>
        <AppProvider app={app}>
            <App />
        </AppProvider>
    </StrictMode>,
);
