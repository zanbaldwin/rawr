import { useApp } from "./app-context";
import { useStore } from "./use-store";

export function UpdateToast() {
    const { update } = useApp();
    const ready = useStore(update.readyStore);
    if (!ready) return null;
    return (
        <aside id="update" aria-label="Update">
            <span>A new version of rawr is ready.</span>
            <button className="primary" type="button" onClick={update.apply}>
                Reload
            </button>
        </aside>
    );
}
