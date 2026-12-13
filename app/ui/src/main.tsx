// Wiring only: create the adapters and the core objects once, and give
// them to the UI.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./assets/app.css";
import { createApi } from "./lib/api/client";
import type { AppContext } from "./lib/app";
import { createCatalogueStore } from "./lib/catalogue/catalogue-store";
import type { Fetch } from "./lib/fetch";
import { createDecoder } from "./lib/platform/decoder";
import { clearCache, estimateStorage } from "./lib/platform/device-storage";
import { createCache } from "./lib/platform/indexeddb";
import { createPwa } from "./lib/platform/pwa";
import { createHashRouter } from "./lib/platform/router";
import { summaryHtml } from "./lib/platform/summary-html";
import { attachSyncTriggers } from "./lib/platform/sync-triggers";
import { applyTheme } from "./lib/platform/theme";
import { createTodayStore } from "./lib/platform/today";
import { uploadFile } from "./lib/platform/upload";
import { createWebValueStore } from "./lib/platform/web-storage";
import { createSession } from "./lib/queue/session";
import { createScan } from "./lib/scan";
import { createChartLibraryStore } from "./lib/stats/chart-library-store";
import { NO_CHART_SELECTION } from "./lib/stats/selection";
import { createStore } from "./lib/store";
import { createReads, followSync } from "./lib/sync/reads";
import { createSummaries } from "./lib/sync/summaries";
import { createSync } from "./lib/sync/sync";
import { createThemeSetting } from "./lib/theme";
import { createUploads } from "./lib/upload";
import { App } from "./ui/app";
import { AppProvider } from "./ui/app-context";

const theme = createThemeSetting(createWebValueStore(() => localStorage));
applyTheme(theme.themeStore);

const fetchImpl: Fetch = (url, init) => fetch(url, init);
const now = () => Date.now();
const cache = createCache();
const decoder = createDecoder();
const sync = createSync({
    fetchImpl,
    cache,
    now,
    timeout: (ms) => AbortSignal.timeout(ms),
    decodeIndex: decoder.decodeIndex,
});
const reads = createReads({ fetchImpl, cache });
const summaries = createSummaries({
    fetchImpl,
    cache,
    libraryStore: sync.libraryStore,
    syncStore: sync.syncStore,
    readBuckets: decoder.readBuckets,
});
const todayStore = createTodayStore();
const session = createSession(createWebValueStore(() => sessionStorage));
const catalogueStore = createCatalogueStore({
    libraryStore: sync.libraryStore,
    readsStore: reads.readsStore,
    todayStore,
    bucketsStore: summaries.bucketsStore,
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
    theme,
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
void summaries.boot();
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
