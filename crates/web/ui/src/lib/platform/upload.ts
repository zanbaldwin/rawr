// One XHR per file: fetch has no upload-progress events and Safari lacks
// request-body streaming, so this is the app's only justified XHR.

import type { UploadResponse } from "@rawr/types/UploadResponse";
import { serverMessage } from "../api/client";
import type { UploadFile } from "../upload";

export const uploadFile: UploadFile = (file, onProgress) =>
    new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/v1/uploads");
        xhr.responseType = "json";
        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
        };
        xhr.onload = () => {
            // Every API response is JSON, always — including errors.
            const body: unknown = xhr.response;
            if (xhr.status === 200 && typeof body === "object" && body !== null && "results" in body) {
                resolve({ kind: "ok", value: body as UploadResponse });
            } else {
                resolve({ kind: "error", message: serverMessage(body) ?? `server answered ${xhr.status}` });
            }
        };
        xhr.onerror = () => resolve({ kind: "offline" });
        const form = new FormData();
        form.append("file", file, file.name);
        xhr.send(form);
    });
