import { TRANSPORT_TIMEOUT_MS } from '../operations/operationLimits';
import { isObject } from '../types/Object/Object';
import type { MtlsClient } from '../utils/mtls/mtlsClient';
import { isString } from '../utils/String/isString';

import {
    NODE_SHELL_EXECUTIONS_PATH, type NodeShellCommand, type NodeShellExecution, type NodeShellExecutionOutput,
} from './nodeShellContract';

// Allow time for node-shell's 40-second stop deadline and the response to reach us.
const STOP_TRANSPORT_TIMEOUT_MS = 50_000;

export type NodeShellExecutionResult = Pick<NodeShellExecution, 'status' | 'error' | 'stdoutTail' | keyof NodeShellExecutionOutput>;

export type StartExecutionResult =
    | { kind: 'started' }
    | { kind: 'refused'; message: string };

export type StopExecutionResult = 'stopped' | 'not_running' | 'not_found';

export type NodeShellApi = {
    /** Throws when the start response is missing or invalid. The command may have started. */
    startExecution: (executionId: string, command: NodeShellCommand) => Promise<StartExecutionResult>;
    /** `undefined` when node-shell does not know the execution. */
    getExecution: (executionId: string) => Promise<NodeShellExecutionResult | undefined>;
    stopExecution: (executionId: string) => Promise<StopExecutionResult>;
};

async function readBody(response: Response): Promise<Record<string, unknown>> {
    const body: unknown = await response.json();

    if (!isObject(body)) {
        throw new Error(`node-shell answered HTTP ${response.status} with a body that is not a JSON object`);
    }

    return body;
}

function readExecution(body: Record<string, unknown>): NodeShellExecutionResult {
    const { execution } = body;

    if (!isObject(execution)) {
        throw new Error('node-shell answered without an execution');
    }

    switch (execution.status) {
    case 'running':
    case 'completed':
    case 'failed':
    case 'stopped':
        return execution as NodeShellExecutionResult;
    default:
        throw new Error('node-shell answered with an invalid execution status');
    }
}

/** Every call goes through the client, because node-shell rejects a caller without its certificate. */
export function createNodeShellApi(client: Pick<MtlsClient, 'fetch'>): NodeShellApi {
    const executionPath = (executionId: string) => {
        return `${NODE_SHELL_EXECUTIONS_PATH}/${encodeURIComponent(executionId)}`;
    };

    return {
        async startExecution(executionId, command) {
            const path = executionPath(executionId);
            const response = await client.fetch(path, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(command),
                signal: AbortSignal.timeout(TRANSPORT_TIMEOUT_MS),
            });

            if (response.ok) {
                await readBody(response);

                return { kind: 'started' };
            }

            const body = await readBody(response).catch(() => {
                return undefined;
            });

            return {
                kind: 'refused',
                message: isString(body?.message) ? body.message : `node-shell answered HTTP ${response.status}`,
            };
        },
        async getExecution(executionId) {
            const path = executionPath(executionId);
            const response = await client.fetch(path, { signal: AbortSignal.timeout(TRANSPORT_TIMEOUT_MS) });

            if (response.status === 404) {
                return undefined;
            }

            const body = await readBody(response);

            if (!response.ok) {
                throw new Error(`node-shell answered HTTP ${response.status}`);
            }

            return readExecution(body);
        },
        async stopExecution(executionId) {
            const path = executionPath(executionId);
            const response = await client.fetch(path, {
                method: 'DELETE',
                signal: AbortSignal.timeout(STOP_TRANSPORT_TIMEOUT_MS),
            });
            const body = await readBody(response);

            switch (response.status) {
            case 202:
                return 'stopped';
            case 200:
                return 'not_running';
            case 404:
                return 'not_found';
            default:
                throw new Error(isString(body.message) ? body.message : `node-shell could not stop the command (HTTP ${response.status})`);
            }
        },
    };
}
