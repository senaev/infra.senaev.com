import { EventEmitter } from 'node:events';

import { vi } from 'vitest';

/** The parts of a child process that runQueryWorker uses. The test emits its output and its exit. */
export function createFakeChildProcess() {
    return Object.assign(new EventEmitter(), {
        stdout: Object.assign(new EventEmitter(), { setEncoding: vi.fn() }),
        stdin: Object.assign(new EventEmitter(), { end: vi.fn() }),
        kill: vi.fn(),
    });
}
