import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';

/** Waits before the next try of a request, and throws if the operation is cancelled meanwhile. */
export async function waitBeforeRetry(seconds: Seconds, execution: CommandExecution): Promise<void> {
    await abortableTimeout(seconds * 1000, execution.signal);
    execution.throwIfAborted();
}
