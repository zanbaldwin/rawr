import { useEffect, useRef } from "react";
import { assertNever } from "../../lib/result";
import { serverState } from "../../lib/sync/sync";
import type { Upload } from "../../lib/upload";
import { uploading } from "../../lib/upload";
import { describeFailure, describeUploads, uploadOutcomeWord } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { useStore } from "../use-store";

/** Where one file has got to, after its name in its row. */
function UploadProgress({ upload }: { upload: Upload }) {
    const { name, state } = upload;
    switch (state.kind) {
        case "queued":
            return <small>Waiting…</small>;
        case "uploading":
            // Every byte sent: the server is reading the file.
            if (state.fraction >= 1) return <small>Processing…</small>;
            return (
                <>
                    <small>Uploading {Math.round(state.fraction * 100)}%</small>
                    <progress value={state.fraction} max={1} aria-label={`Uploading ${name}`} />
                </>
            );
        case "done": {
            const { outcome } = state;
            return (
                <>
                    <mark data-status={outcome.status}>{uploadOutcomeWord(outcome.status)}</mark>
                    <small>{outcome.status === "failed" ? outcome.message : <cite>{outcome.work.title}</cite>}</small>
                </>
            );
        }
        case "failed":
            return (
                <>
                    <mark data-status="failed">{uploadOutcomeWord("failed")}</mark>
                    <small>{describeFailure(state.failure)}</small>
                </>
            );
        default:
            return assertNever(state);
    }
}

interface Props {
    open: boolean;
    onClose: () => void;
}

/** Upload: AO3 HTML downloads go straight into the library, one row per file. */
export function UploadDialog({ open, onClose }: Props) {
    const { uploads, sync } = useApp();
    const list = useStore(uploads.uploadsStore);
    const server = serverState(useStore(sync.syncStore));
    const dialog = useRef<HTMLDialogElement>(null);
    const busy = uploading(list);
    const offline = server === "offline";
    const reachable = server === "reachable";

    useEffect(() => {
        const element = dialog.current;
        if (!element) return;
        if (open && !element.open) element.showModal();
        else if (!open && element.open) element.close();
    }, [open]);

    return (
        <dialog
            id="upload"
            aria-labelledby="upload-title"
            ref={dialog}
            onCancel={(event) => {
                // The address holds the dialog: Escape closes it there.
                event.preventDefault();
                onClose();
            }}
        >
            <header>
                <h2 id="upload-title">Upload works</h2>
                <button className="quiet" type="button" aria-label="Close" title="Close" onClick={onClose}>
                    <Icon name="x" />
                </button>
            </header>
            <p>
                AO3 HTML downloads, compressed or not. Each file goes straight into the library, and rawr recognises
                duplicates and older versions.
            </p>
            <label>
                Files to upload
                {/* No accept: the iOS Files picker hides some HTML downloads under one, and the server reads the
                    extension only as a hint of compression. */}
                <input
                    type="file"
                    multiple
                    disabled={!reachable || busy}
                    aria-describedby={offline ? "upload-offline" : undefined}
                    onChange={(event) => {
                        void uploads.start(Array.from(event.target.files ?? []));
                        event.target.value = "";
                    }}
                />
            </label>
            {offline && (
                <p id="upload-offline">
                    Uploading needs the library server, and it isn’t answering. There is no offline queue: Safari has no
                    way to finish one later.
                </p>
            )}
            {list.length > 0 && (
                <ol aria-label="Files">
                    {list.map((upload, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: two files can share a name, and a new start replaces the whole list.
                        <li key={index}>
                            <strong>{upload.name}</strong>
                            <UploadProgress upload={upload} />
                        </li>
                    ))}
                </ol>
            )}
            <output aria-live="polite">{list.length > 0 && !busy && describeUploads(list)}</output>
        </dialog>
    );
}
