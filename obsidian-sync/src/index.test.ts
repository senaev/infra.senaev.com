import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

const mocks = vi.hoisted(() => {
    return {
        serve: vi.fn(),
        background: vi.fn(),
        diskChecks: vi.fn(),
        closeServer: vi.fn(),
        closeBackground: vi.fn(),
        logger: { error: vi.fn() },
    };
});

vi.mock('./logger', () => {
    return { logger: mocks.logger };
});
vi.mock('./server/runVaultServer', () => {
    return { runVaultServer: mocks.serve };
});
vi.mock('./sync-server/startDiskChecks', () => {
    return { startDiskChecks: mocks.diskChecks };
});
vi.mock('./telegram-post-sync/startTelegramPostSync', () => {
    return { startTelegramPostSyncInBackground: mocks.background };
});

function completion() {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });

    return {
        promise,
        resolve,
    };
}

function observeExit() {
    const exited = completion();
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
        exited.resolve();

        return undefined as never;
    });

    return {
        exit,
        finished: exited.promise,
    };
}

let started = completion();
let serverClosed = completion();
const shutdownSignals = [
    'SIGTERM',
    'SIGINT',
] as const;
const originalSignals = new Map<typeof shutdownSignals[number], Set<unknown>>();

beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    for (const signal of shutdownSignals) {
        originalSignals.set(signal, new Set(process.listeners(signal)));
    }

    mocks.serve.mockResolvedValue({ close: mocks.closeServer });
    started = completion();
    serverClosed = completion();
    mocks.closeServer.mockImplementation(() => {
        serverClosed.resolve();

        return Promise.resolve();
    });
    mocks.closeBackground.mockResolvedValue(undefined);
    mocks.background.mockReturnValue({ close: mocks.closeBackground });
    mocks.diskChecks.mockImplementation(() => {
        started.resolve();

        return { close: () => Promise.resolve() };
    });
});

afterEach(() => {
    for (const signal of shutdownSignals) {
        for (const listener of process.listeners(signal)) {
            if (!originalSignals.get(signal)?.has(listener)) {
                process.removeListener(signal, listener);
            }
        }
    }

    vi.restoreAllMocks();
    vi.useRealTimers();
});

function stop() {
    const listener = process.listeners('SIGTERM').find((candidate) => !originalSignals.get('SIGTERM')?.has(candidate));

    expect(listener).toBeDefined();
    listener?.('SIGTERM');
}

describe('Obsidian process wiring', () => {
    it('closes the HTTP manager and waits for background work past the former deadline', async () => {
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
            ],
        });
        const { exit, finished } = observeExit();
        const backgroundClosed = completion();

        mocks.closeBackground.mockReturnValue(backgroundClosed.promise);
        await import('./index.js');
        await started.promise;
        stop();
        await vi.advanceTimersByTimeAsync(10_001);
        expect(mocks.closeBackground).toHaveBeenCalledTimes(1);
        expect(mocks.closeServer).not.toHaveBeenCalled();
        expect(exit).not.toHaveBeenCalled();
        backgroundClosed.resolve();
        await serverClosed.promise;
        await finished;
        expect(mocks.closeServer).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    });
});
