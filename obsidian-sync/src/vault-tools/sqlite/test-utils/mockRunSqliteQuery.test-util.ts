import { vi } from 'vitest';

import { runSqliteQueryInProcess } from './runSqliteQueryInProcess.test-util';

// Starting a sandboxed Node process per query costs 50-100 ms. Tests run the same engine in
// process; runSqliteQuery.test.ts unmocks this to test the subprocess wiring.
vi.mock(import('../runSqliteQuery.js'), () => {
    return { runSqliteQuery: vi.fn(runSqliteQueryInProcess) };
});
