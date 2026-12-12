import { createHash } from 'node:crypto';

import type { FastifyPluginCallback } from 'fastify';
import { isNodeShellExecutionId } from 'senaev-utils/src/nodeShell/nodeShellContract';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { MAX_STATUS_WAIT_SECONDS, type NodeCommandRequests } from './nodeCommandRequests';

export const NODE_SHELL_WAIT_FINISHED_PATH = '/node-shell/wait-finished';

/** Short enough to stay under the idle timeout of the ingress; the caller asks again. */
export const WAIT_FINISHED_TIMEOUT_MS = 120_000;

const MAX_BODY_BYTES = 1024;
const LOGGED_ID_HASH_LENGTH = 12;

export type NodeShellWaitFinishedOptions = {
    requests: Pick<NodeCommandRequests, 'status'>;
    mcpDomain: string;
    timeoutMs?: number;
};

function sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, ms);

        signal.addEventListener('abort', finish, { once: true });
    });
}

/**
 * `true` once the request has completed. `false` when time runs out, the caller goes away, or the
 * request is unknown: an unknown request waits as long as a live one, so the answer never says
 * whether the ID exists.
 */
async function isFinishedWithin(
    requests: Pick<NodeCommandRequests, 'status'>,
    requestId: string,
    timeoutMs: number,
    signal: AbortSignal
): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;

    while (!signal.aborted) {
        const remainingMs = deadline - Date.now();

        if (remainingMs <= 0) {
            return false;
        }

        const remainingSeconds = Math.ceil(remainingMs / 1000);
        const waitSeconds = Math.min(MAX_STATUS_WAIT_SECONDS, remainingSeconds);
        const { status } = await requests.status(requestId, waitSeconds);

        if (status.type === 'completed') {
            return true;
        }

        if (status.type === 'not_found') {
            await sleep(deadline - Date.now(), signal);

            return false;
        }
    }

    return false;
}

/** The ID of a body that is exactly `{ "requestId": "<id>" }`, `undefined` for anything else. */
function parseRequestId(body: unknown): string | undefined {
    if (!isObject(body) || Object.keys(body).length !== 1) {
        return undefined;
    }

    const { requestId } = body;

    return isString(requestId) && isNodeShellExecutionId(requestId) ? requestId : undefined;
}

/**
 * `POST /node-shell/wait-finished` with `{ "requestId": "<id>" }` on the MCP domain: answers
 * `{ "finished": boolean }` after the node command completed or after about two minutes.
 *
 * It exists so a plain shell loop can wait for a command that was approved in Telegram; the
 * tools of the MCP endpoint need a sign-in that a shell does not have. There is no sign-in
 * here, the unguessable request ID (a random UUID) is the secret. It is read from the body so
 * that it stays out of URLs and access logs, and the answer is a single boolean so that a leaked
 * ID reveals nothing about the command: the caller reads the real status over MCP.
 */
export const nodeShellWaitFinished: FastifyPluginCallback<NodeShellWaitFinishedOptions> = (instance, {
    requests, mcpDomain, timeoutMs = WAIT_FINISHED_TIMEOUT_MS,
}, done) => {
    instance.post<{ Body: unknown }>(NODE_SHELL_WAIT_FINISHED_PATH, {
        constraints: { host: mcpDomain },
        bodyLimit: MAX_BODY_BYTES,
    }, async (request, reply) => {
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

        const finished = await isFinishedWithin(requests, requestId, timeoutMs, abortController.signal);

        return reply.header('Cache-Control', 'no-store').send({ finished });
    });

    done();
};
