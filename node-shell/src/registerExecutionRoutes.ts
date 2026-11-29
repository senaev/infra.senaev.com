import type { FastifyInstance, FastifyReply } from 'fastify';
import {
    isNodeShellCommandText, isNodeShellExecutionId, isNodeShellTimeoutSeconds, NODE_SHELL_EXECUTIONS_PATH,
    NODE_SHELL_MAX_COMMAND_BYTES, NODE_SHELL_MAX_TIMEOUT_SECONDS, type NodeShellCommand,
} from 'senaev-utils/src/nodeShell/nodeShellContract';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';

import { ALLOWED_CALLERS } from './callers';
import type { ExecutionManager } from './executionManager';
import { toPublicExecution } from './executionRecord';

const EXECUTION_ROUTE = `${NODE_SHELL_EXECUTIONS_PATH}/:executionId`;

function isExecutionRequestBody(value: unknown): value is NodeShellCommand {
    if (!isObjectOrArray(value)) {
        return false;
    }

    const {
        host, command, timeoutSeconds,
    } = value;

    return isString(host) && isNodeShellCommandText(command) && isNodeShellTimeoutSeconds(timeoutSeconds);
}

function sendError(reply: FastifyReply, statusCode: number, code: string, message: string): FastifyReply {
    return reply.code(statusCode).send({
        status: 'error',
        code,
        message,
    });
}

export function registerExecutionRoutes(
    server: Pick<FastifyInstance, 'addHook' | 'delete' | 'get' | 'put'>,
    manager: Pick<ExecutionManager, 'start' | 'get' | 'stop'>
): void {
    // First, so it covers every route below.
    registerMtlsCallerAllowlist(server, ALLOWED_CALLERS);

    server.put<{ Params: { executionId: string }; Body: unknown }>(EXECUTION_ROUTE, async (request, reply) => {
        const { executionId } = request.params;

        if (!isNodeShellExecutionId(executionId)) {
            return sendError(reply, 400, 'invalid_execution_id', 'The execution ID must be 1-64 letters, digits or dashes');
        }

        if (!isExecutionRequestBody(request.body)) {
            return sendError(
                reply,
                400,
                'invalid_request',
                `Expected { host, command (1-${NODE_SHELL_MAX_COMMAND_BYTES} bytes without NUL bytes), timeoutSeconds (1-${NODE_SHELL_MAX_TIMEOUT_SECONDS}) }`
            );
        }

        const result = await manager.start({
            executionId,
            host: request.body.host,
            command: request.body.command,
            timeoutSeconds: request.body.timeoutSeconds,
        });

        if (result.kind === 'started') {
            return reply.code(202).send({ execution: toPublicExecution(result.record) });
        }

        if (result.kind === 'existing') {
            return reply.code(200).send({ execution: toPublicExecution(result.record) });
        }

        if (result.kind === 'conflict') {
            return sendError(reply, 409, 'execution_id_conflict', 'This execution ID was used for another request');
        }

        if (result.kind === 'hosts-unavailable') {
            return sendError(reply, 503, 'hosts_unavailable', 'The list of cluster nodes cannot be read; try again later');
        }

        if (result.kind === 'unknown-host') {
            return sendError(reply, 400, 'unknown_host', 'This host is not a node of the cluster');
        }

        return sendError(reply, 429, 'busy', 'Another command is running; try again later');
    });

    server.get<{ Params: { executionId: string } }>(EXECUTION_ROUTE, (request, reply) => {
        const record = isNodeShellExecutionId(request.params.executionId)
            ? manager.get(request.params.executionId)
            : undefined;

        if (record === undefined) {
            return sendError(reply, 404, 'not_found', 'No such execution');
        }

        return reply.send({ execution: toPublicExecution(record) });
    });

    server.delete<{ Params: { executionId: string } }>(EXECUTION_ROUTE, async (request, reply) => {
        const { executionId } = request.params;

        if (!isNodeShellExecutionId(executionId)) {
            return sendError(reply, 404, 'not_found', 'No such execution');
        }

        const result = await manager.stop(executionId);

        if (result.kind === 'not-found') {
            return sendError(reply, 404, 'not_found', 'No such execution');
        }

        if (result.kind === 'stop-failed') {
            return sendError(reply, 502, 'stop_failed', 'The command could not be stopped on its host; try again');
        }

        // 202: the command has stopped, and its result is saved soon after; 200: nothing ran any more.
        return reply.code(result.kind === 'stopped' ? 202 : 200).send({ execution: toPublicExecution(result.record) });
    });
}
