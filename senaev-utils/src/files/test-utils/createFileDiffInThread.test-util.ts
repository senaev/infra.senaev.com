import type { CommandExecution } from '../../commands/CommandExecution';
import { createFileDiff } from '../createFileDiff';

/**
 * Test double of createFileDiffAsync: the real diff in the test thread, with the same abort check
 * and cooperative checkpoint. Native worker lifecycle and abort are tested by
 * createFileDiffAsync.integration.test.ts.
 */
export async function createFileDiffInThread(path: string, before: string, after: string, execution: CommandExecution) {
    execution.throwIfAborted();
    await execution.checkpoint();

    return createFileDiff(path, before, after);
}
