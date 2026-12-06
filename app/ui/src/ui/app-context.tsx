import type { ReactNode } from "react";
import { createContext, use } from "react";
import type { AppContext } from "../lib/app";

const Context = createContext<AppContext | null>(null);

export function AppProvider({ app, children }: { app: AppContext; children: ReactNode }) {
    return <Context value={app}>{children}</Context>;
}

/** The core objects and adapters that main.tsx created. */
export function useApp(): AppContext {
    const app = use(Context);
    if (app === null) throw new Error("useApp needs an AppProvider above it");
    return app;
}
