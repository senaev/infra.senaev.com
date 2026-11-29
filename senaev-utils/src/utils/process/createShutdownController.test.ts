import { EventEmitter } from 'node:events';

import {
    describe, expect, it, vi,
} from 'vitest';

import { createShutdownController } from './createShutdownController';

function createFakeProcess() {
    let exited: (code: number) => void = () => {
        return undefined;
    };
    const exitCode = new Promise<number>((resolve) => {
        exited = resolve;
    });

    return Object.assign(new EventEmitter(), {
        exit: vi.fn((code: number) => {
            return exited(code);
        }),
        exitCode,
    });
}

describe('createShutdownController', () => {
    it('closes in the reverse order, awaiting each closer, then exits with 0', async () => {
        const process = createFakeProcess();
        const mock = vi.fn();
        const subscribeShutdown = createShutdownController(process, mock);
        const events: string[] = [];
        let finishSecond: () => void = () => {
            return undefined;
        };
        let secondStarted: () => void = () => {
            return undefined;
        };
        const secondHasStarted = new Promise<void>((resolve) => {
            secondStarted = resolve;
        });

        subscribeShutdown(() => {
            events.push('first');
        });
        subscribeShutdown(() => {
            return new Promise<void>((resolve) => {
                secondStarted();
                finishSecond = () => {
                    events.push('second');
                    resolve();
                };
            });
        });
        subscribeShutdown(() => {
            events.push('third');
        });

        process.emit('SIGTERM');
        await secondHasStarted;

        expect(events).toEqual(['third']);
        expect(process.exit).not.toHaveBeenCalled();

        finishSecond();

        expect(await process.exitCode).toBe(0);
        expect(events).toEqual([
            'third',
            'second',
            'first',
        ]);
    });

    it('reports a closer that throws, still runs the others, and exits with 1', async () => {
        const process = createFakeProcess();
        const reportError = vi.fn();
        const subscribeShutdown = createShutdownController(process, reportError);
        const closeFirst = vi.fn();
        const failure = new Error('close failed');

        subscribeShutdown(closeFirst);
        subscribeShutdown(() => {
            throw failure;
        });

        process.emit('SIGINT');

        expect(await process.exitCode).toBe(1);
        expect(reportError).toHaveBeenCalledExactlyOnceWith(failure);
        expect(closeFirst).toHaveBeenCalledTimes(1);
    });

    it('shuts down once, even when both signals arrive', async () => {
        const process = createFakeProcess();
        const mock = vi.fn();
        const subscribeShutdown = createShutdownController(process, mock);
        const close = vi.fn();

        subscribeShutdown(close);
        process.emit('SIGTERM');
        process.emit('SIGINT');
        await process.exitCode;

        expect(process.exit).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('listens once for each signal, so a second signal is left to the default handler', () => {
        const process = createFakeProcess();

        const mock = vi.fn();

        createShutdownController(process, mock);

        const listenerCountResult2 = process.listenerCount('SIGTERM');

        expect(listenerCountResult2).toBe(1);
        const listenerCountResult = process.listenerCount('SIGINT');

        expect(listenerCountResult).toBe(1);

        process.emit('SIGTERM');

        const listenerCountResult3 = process.listenerCount('SIGTERM');

        expect(listenerCountResult3).toBe(0);
    });
});
