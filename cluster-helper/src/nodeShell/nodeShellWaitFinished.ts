import { createHash } from 'node:crypto';

import type { FastifyPluginCallback } from 'fastify';
import { isNodeShellExecutionId } from 'senaev-utils/src/nodeShell/nodeShellContract';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import { MAX_STATUS_WAIT_SECONDS, type NodeCommandRequests } from './nodeCommandRequests';

export const NODE_SHELL_WAIT_FINISHED_PATH = '/node-shell/wait-finished';

const LOGGED_ID_HASH_LENGTH = 12;

export type NodeShellWaitFinishedOptions = {
    requests: Pick<NodeCommandRequests, 'status'>;
    mcpDomain: string;
};

/**
 * Waits like the status tool, up to `MAX_STATUS_WAIT_SECONDS` for a status change, and tells
 * whether the request has completed. An unknown request waits the full time and answers `false`
 * too, so the answer never says whether the ID exists.
 */
async function isFinished(
    requests: Pick<NodeCommandRequests, 'status'>,
    requestId: string,
    signal: AbortSignal
): Promise<boolean> {
    const { status } = await requests.status(requestId, MAX_STATUS_WAIT_SECONDS);

    if (status.type === 'not_found') {
        await abortableTimeout(MAX_STATUS_WAIT_SECONDS * 1000, signal);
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

        const abortController = new AbortController();

        // `close` also comes after a normal end, when aborting changes nothing.
        reply.raw.on('close', () => abortController.abort());

        // The ID is a secret: log only a hash that tells two calls for the same request apart.
        request.log.info({
            requestIdHash: createHash('sha256').update(requestId).digest('hex').slice(0, LOGGED_ID_HASH_LENGTH),
        }, '⏳ Waiting for a node command to finish');

        const finished = await isFinished(requests, requestId, abortController.signal);

        return reply.header('Cache-Control', 'no-store').send({ finished });
    });

    done();
};
