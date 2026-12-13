// The worker of `decoder.ts`: it parses and decodes off the main thread,
// where a large index or a first visit's summaries would freeze the page.

import type { DecodeRequest } from "./decode-job";
import { runDecode } from "./decode-job";

const scope = self as unknown as {
    onmessage: ((event: MessageEvent<DecodeRequest>) => void) | null;
    postMessage: (message: unknown) => void;
};

scope.onmessage = ({ data }) => scope.postMessage(runDecode(data));
