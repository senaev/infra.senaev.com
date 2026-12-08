import type { NodeShellExecution } from 'senaev-utils/src/nodeShell/nodeShellContract';

/** Stored in memory. A restart forgets the records while any running command continues. */
export type ExecutionRecord = NodeShellExecution & {
    /** SHA-256 of the request, to tell a repeated request from a different one with the same ID. */
    requestHash: string;
};

export function toPublicExecution({ requestHash: _requestHash, ...execution }: ExecutionRecord): NodeShellExecution {
    return execution;
}
