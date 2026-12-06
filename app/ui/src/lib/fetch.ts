/** The part of `fetch` that the core uses, given by main.tsx or a test. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
