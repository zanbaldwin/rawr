/** The `default` of an exhaustive `switch`: the type check fails when a case is missing. */
export function assertNever(value: never): never {
    throw new Error(`unexpected value: ${JSON.stringify(value)}`);
}
