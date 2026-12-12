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
