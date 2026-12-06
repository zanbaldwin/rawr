/** Small values kept by key. The adapters in `platform/` never throw: a value that cannot be read is `undefined`,
 * and a value that cannot be saved is lost. Read what comes back as untrusted. */
export interface ValueStore {
    get: (key: string) => unknown;
    set: (key: string, value: unknown) => void;
}
