import { assertNever } from "../lib/result";
import type { Route } from "../lib/route";
import { AboutScreen } from "../screens/AboutScreen";
import { StatsScreen } from "../screens/StatsScreen";
import { UploadScreen } from "../screens/UploadScreen";
import { useApp } from "./app-context";
import { Banner } from "./banner";
import { BootState } from "./boot-state";
import { CatalogueView } from "./catalogue/catalogue-view";
import { ErrorBoundary } from "./error-boundary";
import { OfflineNotice } from "./offline-notice";
import { QueueView } from "./queue/queue-view";
import { SaidProvider } from "./said";
import { UpdateToast } from "./update-toast";
import { useBodyState } from "./use-body-state";
import { useStore } from "./use-store";

export function App() {
    return (
        <ErrorBoundary label="the app">
            <SaidProvider>
                <Banner />
                <OfflineNotice />
                <main>
                    <ErrorBoundary label="this view">
                        <View />
                    </ErrorBoundary>
                </main>
                <UpdateToast />
            </SaidProvider>
        </ErrorBoundary>
    );
}

/** The style sheet's name for the layout of each route. */
function layoutOf(route: Route): string {
    switch (route.name) {
        case "catalogue":
            return "browse";
        case "queue":
            return "queue";
        case "stats":
        case "upload":
        case "about":
        case "notfound":
            return "insights";
        default:
            return assertNever(route);
    }
}

function View() {
    const { sync, router, catalogueStore } = useApp();
    const { route } = useStore(router.routeStore);
    const state = useStore(sync.syncStore);
    const library = useStore(sync.libraryStore);
    const catalogue = useStore(catalogueStore);
    useBodyState("view", layoutOf(route));

    if (library === null || catalogue === null) {
        return <BootState state={state} preparing={library === null ? null : library.count} />;
    }
    switch (route.name) {
        case "catalogue":
            return <CatalogueView catalogue={catalogue} />;
        case "queue":
            return <QueueView catalogue={catalogue} />;
        case "stats":
            return (
                <section id="insights" aria-label="Stats">
                    <StatsScreen library={library} />
                </section>
            );
        case "upload":
            return (
                <section id="insights" aria-label="Upload">
                    <UploadScreen />
                </section>
            );
        case "about":
            return (
                <section id="insights" aria-label="About">
                    <AboutScreen />
                </section>
            );
        case "notfound":
            return (
                <section id="insights" aria-label="Not found">
                    <p>That page doesn’t exist.</p>
                </section>
            );
        default:
            return assertNever(route);
    }
}
