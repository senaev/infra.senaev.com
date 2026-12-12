import { vi } from 'vitest';

import { createFileDiffInThread } from './createFileDiffInThread.test-util';

// Domain tests exercise edits/publication with real diff output. Native worker
// lifecycle and abort coverage live in the isolated senaev-utils integration suite.
vi.mock(import('../createFileDiffAsync'), () => {
    return { createFileDiffAsync: vi.fn(createFileDiffInThread) };
});
