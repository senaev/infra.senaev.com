import { createHash } from 'node:crypto';

import type { FastifyPluginCallback } from 'fastify';
import { isNodeShellExecutionId } from 'senaev-utils/src/nodeShell/nodeShellContract';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import {
    MAX_STATUS_WAIT_SECONDS, type NodeCommandRequests, UNKNOWN_REQUEST_ERROR,
} from './nodeCommandRequests';

export const NODE_SHELL_WAIT_FINISHED_PATH = '/node-shell/wait-finished';

const LOGGED_ID_HASH_LENGTH = 12;

export type NodeShellWaitFinishedOptions = {
    requests: Pick<NodeCommandRequests, 'status'>;
    mcpDomain: string;
};

/**
 * Waits like the status tool, up to `MAX_STATUS_WAIT_SECONDS` for a status change, and tells
 * whether the request has completed, or `not_found` for an unknown request.
 */
async function isFinished(
    requests: Pick<NodeCommandRequests, 'status'>,
    requestId: string
): Promise<boolean | 'not_found'> {
    const { status } = await requests.status(requestId, MAX_STATUS_WAIT_SECONDS);

    if (status.type === 'not_found') {
        return 'not_found';
    }

    return status.type === 'completed';
}

/** The ID of a body that is exactly `{ "requestId": "<id>" }`, `undefined` for anything else. */
function parseRequestId(body: unknown): string | undefined {
    if (!isObject(body) || getObjectKeys(body).length !== 1) {
        return undefined;
    }

    const { requestId } = body;

    if (isString(requestId) && isNodeShellExecutionId(requestId)) {
        return requestId;
    }

    return undefined;
}

/**
 * `POST /node-shell/wait-finished` with `{ "requestId": "<id>" }` on the MCP domain: answers
 * `{ "finished": boolean }` as soon as the status changes, or after `MAX_STATUS_WAIT_SECONDS`.
 * An unknown request answers 404 with an error at once, so a waiting loop stops instead of
 * waiting for two hours for a request that cluster-helper forgot when it restarted.
 *
 * It exists so a plain shell loop can wait for a command that was approved in Telegram; the
 * tools of the MCP endpoint need a sign-in that a shell does not have. There is no sign-in
 * here, the unguessable request ID (a random UUID) is the secret. It is read from the body so
 * that it stays out of URLs and access logs, and the answer is a single boolean so that a leaked
 * ID reveals nothing about the command: the caller reads the real status over MCP.
 */
export const nodeShellWaitFinished: FastifyPluginCallback<NodeShellWaitFinishedOptions> = (instance, {
    requests, mcpDomain,
}, done) => {
    instance.post<{ Body: unknown }>(NODE_SHELL_WAIT_FINISHED_PATH, { constraints: { host: mcpDomain } }, async (request, reply) => {
        const requestId = parseRequestId(request.body);

        if (requestId === undefined) {
            return reply.code(400).send({ error: 'The body must be {"requestId": "<id>"}' });
        }

        // The ID is a secret: log only a hash that tells two calls for the same request apart.
        request.log.info({
            requestIdHash: createHash('sha256').update(requestId).digest('hex').slice(0, LOGGED_ID_HASH_LENGTH),
        }, '⏳ Waiting for a node command to finish');

        const finished = await isFinished(requests, requestId);

        reply.header('Cache-Control', 'no-store');

        if (finished === 'not_found') {
            return reply.code(404).send({ error: UNKNOWN_REQUEST_ERROR });
        }

        return reply.send({ finished });
    });

    done();
};
