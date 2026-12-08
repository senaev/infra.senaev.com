import { Buffer } from 'node:buffer';

import { isPositiveInteger } from '../types/Number/PositiveInteger';
import { isNonEmptyString } from '../utils/String/NonEmptyString/NonEmptyString';

export const NODE_SHELL_EXECUTIONS_PATH = '/executions';
export const NODE_SHELL_MAX_COMMAND_BYTES = 16 * 1024;
export const NODE_SHELL_MAX_TIMEOUT_SECONDS = 3600;
export const NODE_SHELL_STDOUT_PREVIEW_CHARACTERS = 2048;

/** The body of a request to start an execution. */
export type NodeShellCommand = {
    host: string;
    command: string;
    timeoutSeconds: number;
};

export type NodeShellExecutionOutput = {
    /** `null` when a signal ended the process. */
    exitCode: number | null;
    signal: string | null;
    stdout: string;
    stderr: string;
    /** The executor dropped output beyond its limit. */
    outputTruncated: boolean;
};

/**
 * `completed` means the command exited on its own. `failed` covers start failures,
 * deadlines, and cases where the executor could not observe the command finish.
 * `stopped` means an explicit stop ended the execution.
 */
export type NodeShellExecution = Partial<NodeShellExecutionOutput> & {
    executionId: string;
    host: string;
    status: 'running' | 'completed' | 'failed' | 'stopped';
    startedAt: string;
    /** The latest time the command can still run on its host. */
    endsBy: string;
    finishedAt?: string;
    stoppedAt?: string;
    error?: string;
    /** The last part of stdout when its captured prefix was truncated. */
    stdoutTail?: string;
};

/** IDs also appear in systemd unit names. */
export function isNodeShellExecutionId(value: string): boolean {
    return /^[A-Za-z0-9-]{1,64}$/u.test(value);
}

export function isNodeShellCommandText(value: unknown): value is string {
    return isNonEmptyString(value) && !value.includes('\0') && Buffer.byteLength(value) <= NODE_SHELL_MAX_COMMAND_BYTES;
}

export function isNodeShellTimeoutSeconds(value: unknown): value is number {
    return isPositiveInteger(value) && value <= NODE_SHELL_MAX_TIMEOUT_SECONDS;
}
