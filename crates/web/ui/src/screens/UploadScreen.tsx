import type { UploadOutcome } from "@rawr/types/UploadOutcome";
import { useRef, useState } from "react";
import { uploadAll, uploadFile } from "../lib/platform/upload";
import { useApp } from "../ui/app-context";
import { useStore } from "../ui/use-store";

type JobState =
    | { phase: "queued" }
    | { phase: "uploading"; fraction: number }
    | { phase: "done"; outcome: UploadOutcome }
    | { phase: "failed"; message: string };

interface Job {
    name: string;
    state: JobState;
}

const OUTCOME_LABEL: Record<UploadOutcome["status"], string> = {
    added: "Added",
    upgraded: "Upgraded",
    unchanged: "Already in the library",
    outdated: "Older than the library copy",
    failed: "Failed",
};

export function UploadScreen() {
    const { sync } = useApp();
    const state = useStore(sync.syncStore);
    const [jobs, setJobs] = useState<Job[]>([]);
    const [busy, setBusy] = useState(false);
    const inputRef = useRef<HTMLInputElement | null>(null);

    const start = async (files: File[]) => {
        if (files.length === 0) return;
        setBusy(true);
        setJobs(files.map((file) => ({ name: file.name, state: { phase: "queued" } })));
        const patch = (index: number, jobState: JobState) => {
            setJobs((prev) => prev.map((job, i) => (i === index ? { ...job, state: jobState } : job)));
        };
        let changed = false;
        // One request per file, two at a time.
        await uploadAll(files, 2, async (file, index) => {
            patch(index, { phase: "uploading", fraction: 0 });
            const result = await uploadJob(file, (fraction) => patch(index, { phase: "uploading", fraction }));
            if (result.phase === "done" && CHANGES_LIBRARY.has(result.outcome.status)) changed = true;
            patch(index, result);
        });
        setBusy(false);
        if (changed) void sync.refresh();
    };

    if (!state.online) {
        return (
            <section>
                <h1>Upload</h1>
                <p>
                    Uploading needs the library server, and it isn’t reachable right now. (There’s no offline upload
                    queue on purpose — Safari has no way to finish it later.)
                </p>
            </section>
        );
    }

    return (
        <section>
            <h1>Upload</h1>
            <small>
                AO3 HTML downloads (compressed is fine). Files import straight into the library; duplicates and older
                versions are recognised and skipped.
            </small>
            <input
                ref={inputRef}
                type="file"
                multiple
                // Deliberately loose: the iOS Files picker hides legitimate files
                // under a stricter accept, and the server treats the extension as
                // a compression hint only.
                onChange={(e) => {
                    void start(Array.from(e.target.files ?? []));
                    e.target.value = "";
                }}
                disabled={busy}
            />
            {jobs.length > 0 && (
                <ol>
                    {jobs.map((job, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: replaced by the new UI
                        <li key={`${job.name}-${index}`}>
                            <strong>{job.name}</strong>
                            <span>{describe(job.state)}</span>
                            {job.state.phase === "uploading" && (
                                <progress value={job.state.fraction} max={1} aria-label={`Uploading ${job.name}`} />
                            )}
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}

const CHANGES_LIBRARY = new Set<UploadOutcome["status"]>(["added", "upgraded", "outdated"]);

/** Uploads one file. Gives the job's final state, for success and failure alike. */
async function uploadJob(file: File, onProgress: (fraction: number) => void): Promise<JobState> {
    try {
        const response = await uploadFile(file, onProgress);
        const outcome = response.results[0]?.outcome ?? { status: "failed", message: "empty response", kind: "api" };
        return { phase: "done", outcome };
    } catch (error) {
        return { phase: "failed", message: String(error) };
    }
}

function describe(state: JobState): string {
    switch (state.phase) {
        case "queued":
            return "Waiting…";
        case "uploading":
            return `Uploading ${Math.round(state.fraction * 100)}%`;
        case "done": {
            const outcome = state.outcome;
            if (outcome.status === "failed") return `Failed: ${outcome.message}`;
            return `${OUTCOME_LABEL[outcome.status]} — ${outcome.work.title}`;
        }
        case "failed":
            return `Failed: ${state.message}`;
    }
}
