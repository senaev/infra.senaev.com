import { TRANSPORT_TIMEOUT_MS } from 'senaev-utils/src/operations/operationLimits';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { NODE_SHELL_URL } from '../mtlsServiceUrls';

/** An execution as node-shell returns it (`node-shell/src/executionRecord.ts`). */
export type NodeShellExecution = {
    status: 'running' | 'completed' | 'failed' | 'stopped';
    exitCode?: number | null;
    signal?: string | null;
    stdout?: string;
    stderr?: string;
    outputTruncated?: boolean;
    error?: string;
};

export type NodeShellCommand = {
    host: string;
    command: string;
    timeoutSeconds: number;
};

export type StartExecutionResult =
    | { kind: 'started' }
    | { kind: 'refused'; message: string };

export type NodeShellApi = {
    /** Throws when node-shell cannot be reached: then it is unknown whether the command started. */
    startExecution: (executionId: string, command: NodeShellCommand) => Promise<StartExecutionResult>;
    /** `undefined` when node-shell does not know the execution. */
    getExecution: (executionId: string) => Promise<NodeShellExecution | undefined>;
};

async function readBody(response: Response): Promise<Record<string, unknown>> {
    const body: unknown = await response.json();

    if (!isObject(body)) {
        throw new Error(`node-shell answered HTTP ${response.status} with a body that is not a JSON object`);
    }

    return body;
}

function readExecution(body: Record<string, unknown>): NodeShellExecution {
    const { execution } = body;

    if (!isObject(execution) || !isString(execution.status)) {
        throw new Error('node-shell answered without an execution');
    }

    return execution as NodeShellExecution;
}

/** Every call goes through the client, because node-shell rejects a caller without its certificate. */
export function createNodeShellApi(client: Pick<MtlsClient, 'fetch'>): NodeShellApi {
    const executionUrl = (executionId: string) => `${NODE_SHELL_URL}/executions/${encodeURIComponent(executionId)}`;

    return {
        async startExecution(executionId, command) {
            const response = await client.fetch(executionUrl(executionId), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(command),
                signal: AbortSignal.timeout(TRANSPORT_TIMEOUT_MS),
            });
            const body = await readBody(response);

            if (response.ok) {
                return { kind: 'started' };
            }

            return {
                kind: 'refused',
                message: isString(body.message) ? body.message : `node-shell answered HTTP ${response.status}`,
            };
        },
        async getExecution(executionId) {
            const response = await client.fetch(executionUrl(executionId), { signal: AbortSignal.timeout(TRANSPORT_TIMEOUT_MS) });

            if (response.status === 404) {
                return undefined;
            }

            const body = await readBody(response);

            if (!response.ok) {
                throw new Error(`node-shell answered HTTP ${response.status}`);
            }

            return readExecution(body);
        },
    };
}
