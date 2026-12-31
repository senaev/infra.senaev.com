import type { RelativePath } from '../types/Path/RelativePath';
import { MILLISECONDS_IN_SECOND } from '../types/Time/const';
import type { Milliseconds } from '../types/Time/Milliseconds';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';
import { abortableTimeout } from '../utils/Abort/abortableTimeout/abortableTimeout';
import { stringifyUnknownError } from '../utils/Error/stringifyUnknownError/stringifyUnknownError';

import { syncVault } from './syncVault';
import type { ClientDevice } from './ClientDevice';
import type { SyncApi } from './SyncApi';

const RETRY_DELAY: Milliseconds = 10 * MILLISECONDS_IN_SECOND;
/** Longer than the server waits. A phone that changes the network can lose the answer without an error. */
const LONGEST_WAIT: Milliseconds = 40 * MILLISECONDS_IN_SECOND;

export type SyncStatus =
    | { type: 'syncing' }
    | { type: 'synced'; syncedAt: UnixTimeMs }
    /** These paths are tried again soon. */
    | { type: 'unfinished'; paths: RelativePath[] }
    | { type: 'interrupted'; message: string };

export type SyncLoop = {
    /** After a change on this device, or when the connection can be back. It never starts a second sync at the same time. */
    syncNow: VoidFunction;
    /** Resolves when the running sync has ended. */
    stop: () => Promise<void>;
};

/** Keeps the vault equal to the server until it is stopped. */
export function startSyncLoop({
    device, server, onStatus,
}: {
    device: ClientDevice;
    server: SyncApi;
    onStatus: (status: SyncStatus) => void;
}): SyncLoop {
    const {
        syncState, now, onAction,
    } = device;
    let pause = new AbortController();
    let isStopped = false;
    let isInterrupted = false;

    /** Resolves when it is time for the next sync. */
    async function syncAndWait(signal: AbortSignal): Promise<void> {
        onStatus({ type: 'syncing' });

        const unfinishedPaths = await syncVault(device, server);
        const lastHandledChange = await syncState.readLastHandledChange();

        if (isInterrupted) {
            isInterrupted = false;
            onAction({ type: 'resumed' });
        }

        if (unfinishedPaths.length > 0 || lastHandledChange === null) {
            onStatus({
                type: 'unfinished',
                paths: unfinishedPaths,
            });
            await abortableTimeout(RETRY_DELAY, signal);

            return;
        }

        onStatus({
            type: 'synced',
            syncedAt: now(),
        });

        if (!signal.aborted) {
            await Promise.race([
                server.waitForNextChange(lastHandledChange),
                abortableTimeout(LONGEST_WAIT, signal),
            ]);
        }
    }

    async function run(): Promise<void> {
        while (!isStopped) {
            // Created before the sync, so a change during the sync also ends the next pause.
            pause = new AbortController();

            try {
                await syncAndWait(pause.signal);
            } catch (error) {
                const message = stringifyUnknownError(error);

                if (!isInterrupted) {
                    isInterrupted = true;
                    onAction({
                        type: 'interrupted',
                        message,
                    });
                }

                onStatus({
                    type: 'interrupted',
                    message,
                });
                await abortableTimeout(RETRY_DELAY, pause.signal);
            }

            // Stops the timer when the server has answered first.
            pause.abort();
        }
    }

    const running = run();

    return {
        syncNow: () => pause.abort(),
        stop: () => {
            isStopped = true;
            pause.abort();

            return running;
        },
    };
}
