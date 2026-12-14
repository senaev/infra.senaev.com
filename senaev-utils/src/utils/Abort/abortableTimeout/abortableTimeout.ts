/** Resolves after `ms`, or at once when `signal` aborts. Never rejects, so the caller checks `signal.aborted` if it matters. */
export function abortableTimeout(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, ms);

        if (signal.aborted) {
            finish();

            return;
        }

        signal.addEventListener('abort', finish, { once: true });
    });
}
