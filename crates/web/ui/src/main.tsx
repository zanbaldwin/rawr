import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { reads, sync } from "./data/instance";
import { attachPwa } from "./lib/platform/pwa";
import { attachRouter } from "./lib/platform/router";
import { attachSyncTriggers } from "./lib/platform/sync-triggers";
import { followSync } from "./lib/sync/reads";
import "./styles.css";

attachRouter();
attachSyncTriggers(sync);
attachPwa(sync);
followSync(reads, sync.syncStore);
void reads.boot();
void sync.boot();

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
