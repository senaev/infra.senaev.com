/** Aborts when `timeoutMs` passes, or earlier when the optional `signal` of the caller aborts. */
export function createAbortSignalWithTimeout(timeoutMs: number, signal?: AbortSignal): AbortSignal {
    if (signal) {
        return AbortSignal.any([
            signal,
            AbortSignal.timeout(timeoutMs),
        ]);
    }

    return AbortSignal.timeout(timeoutMs);
}
