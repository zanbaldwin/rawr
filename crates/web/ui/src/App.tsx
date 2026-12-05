import { ErrorBoundary } from "./components/ErrorBoundary";
import { Header } from "./components/Header";
import { OfflineBanner } from "./components/OfflineBanner";
import { ReadToast } from "./components/ReadToast";
import { sync } from "./data/instance";
import { useLibrary, useSyncState } from "./hooks/useSync";
import { applyUpdate, updateStore } from "./lib/platform/pwa";
import { routeStore } from "./lib/platform/router";
import { formatBytes } from "./lib/wording";
import { AboutScreen } from "./screens/AboutScreen";
import { ListScreen } from "./screens/ListScreen";
import { StatsScreen } from "./screens/StatsScreen";
import { UploadScreen } from "./screens/UploadScreen";
import { WorkScreen } from "./screens/WorkScreen";
import { useStore } from "./ui/use-store";

export function App() {
    return (
        <ErrorBoundary label="the app">
            <Header />
            <OfflineBanner />
            <UpdateToast />
            <main>
                <ErrorBoundary label="this screen">
                    <Screen />
                </ErrorBoundary>
            </main>
            <ReadToast />
        </ErrorBoundary>
    );
}

function UpdateToast() {
    const { waiting } = useStore(updateStore);
    if (!waiting) return null;
    return (
        <aside>
            <span>A new version is ready.</span>
            <button type="button" onClick={applyUpdate}>
                Reload
            </button>
        </aside>
    );
}

function Screen() {
    const { route, params } = useStore(routeStore);
    const library = useLibrary();
    const state = useSyncState();

    // The one screen the app cannot render: no cache and no server.
    if (state.status === "failed" && library === null) {
        return (
            <div className="full-state">
                <h1>Nothing here yet</h1>
                <p>Nothing’s cached on this device, and the library server isn’t answering. Is the NAS awake?</p>
                <small>{state.error}</small>
                <button type="button" className="primary" onClick={() => void sync.refresh()}>
                    Try again
                </button>
            </div>
        );
    }

    if (library === null) {
        const progress =
            state.total !== null && state.total > 0
                ? `${formatBytes(state.received)} of ${formatBytes(state.total)}`
                : state.received > 0
                  ? `${formatBytes(state.received)} received`
                  : "";
        return (
            <div className="full-state">
                <h1>Downloading your library…</h1>
                <p>First run: fetching the whole index. Every later launch starts instantly from this device.</p>
                {state.total !== null && state.total > 0 && (
                    <progress value={state.received} max={state.total} aria-label="Download progress" />
                )}
                <small>{progress}</small>
            </div>
        );
    }

    switch (route.name) {
        case "list":
            return <ListScreen library={library} params={params} />;
        case "work":
            return <WorkScreen library={library} id={route.id} />;
        case "upload":
            return <UploadScreen />;
        case "stats":
            return <StatsScreen library={library} />;
        case "about":
            return <AboutScreen />;
        case "notfound":
            return <p>That page doesn’t exist.</p>;
    }
}
