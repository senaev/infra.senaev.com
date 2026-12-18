import { setImmediate as yieldImmediate } from 'node:timers/promises';

import type { AbsolutePath } from '../types/Path/AbsolutePath';
import type { RelativePath } from '../types/Path/RelativePath';

/** Host capabilities available to a command, independent of any protocol or manager. */
export type CommandExecution = {
    readonly signal: AbortSignal;
    checkpoint: () => Promise<void>;
    throwIfAborted: () => void;
    log: (stream: 'stdout' | 'stderr', text: string) => void;
    /** Adds a file that the command created, changed or removed to the changed files of its operation. */
    updateChangedFilesList: (path: AbsolutePath | RelativePath) => void;
};

/** A standalone caller can supply cancellation and observers without an operation backend. */
export function createCommandExecution(options: {
    signal?: AbortSignal;
    log?: CommandExecution['log'];
    updateChangedFilesList?: CommandExecution['updateChangedFilesList'];
} = {}): CommandExecution {
    const signal = options.signal ?? new AbortController().signal;

    return {
        signal,
        throwIfAborted: () => signal.throwIfAborted(),
        checkpoint: async () => {
            signal.throwIfAborted();
            await yieldImmediate();
            signal.throwIfAborted();
        },
        log: options.log ?? (() => {}),
        updateChangedFilesList: options.updateChangedFilesList ?? (() => {}),
    };
}

export type Command<Config, Input, Output> = (config: Config, input: Input, execution: CommandExecution) => Promise<Output>;
