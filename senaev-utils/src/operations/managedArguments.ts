/** Execution envelope fields belong to the adapter, never to domain commands. */
export const MANAGED_ARGUMENT_KEYS = [
    'executionPolicy',
    'timeoutSeconds',
    'requestId',
] as const;

export function domainArguments(args: Record<string, unknown>): Record<string, unknown> {
    const filteredItems = Object.entries(args).filter(([key]) => {
        return !(MANAGED_ARGUMENT_KEYS as readonly string[]).includes(key);
    });

    return Object.fromEntries(filteredItems);
}
