import { vi } from 'vitest';

import { runCsvQueryInProcess } from './runCsvQueryInProcess.test-util';

// Starting a sandboxed Node process per query costs 50-100 ms. Tests run the same engine in
// process; runCsvQuery.test.ts unmocks this to test the subprocess wiring.
vi.mock(import('../runCsvQuery.js'), () => {
    return { runCsvQuery: vi.fn(runCsvQueryInProcess) };
});
