import { vi } from 'vitest';

// Test files share workers (`isolate: false` in vitest.config.mts), so each file must start as if
// it had a worker of its own. This setup file runs before each test file and drops what the files
// before it left in the worker.

// Our own modules load again, so a file's vi.mock reaches the modules that import the mocked
// one. Packages from node_modules stay loaded: loading them is most of the cost of a new worker.
vi.resetModules();

// Spies, fake timers and stubbed env variables or globals of the previous file.
vi.restoreAllMocks();
vi.useRealTimers();
vi.unstubAllEnvs();
vi.unstubAllGlobals();

// Timers that the previous file left, for example those of lru-cache, which removes old entries
// one second later. Such a timer fires during a later file and can add a timer to its fake clock.
const worker = globalThis as typeof globalThis & { timersOfTestFile?: NodeJS.Timeout[] };

if (worker.timersOfTestFile === undefined) {
    const timers: NodeJS.Timeout[] = [];

    worker.timersOfTestFile = timers;
    worker.setTimeout = new Proxy(worker.setTimeout, {
        apply: (realSetTimeout, thisArgument, args) => {
            const timer = Reflect.apply(realSetTimeout, thisArgument, args) as NodeJS.Timeout;

            timers.push(timer);

            return timer;
        },
    });
}

for (const timer of worker.timersOfTestFile.splice(0)) {
    clearTimeout(timer);
}
