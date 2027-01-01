import {
    isNodeShellCommandText, isNodeShellExecutionId, NODE_SHELL_MAX_COMMAND_BYTES,
} from 'senaev-utils/src/nodeShell/nodeShellContract';
import type { ToolDefinition } from 'senaev-utils/src/toolServer/toolDefinition';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import type { ToolFamily, ToolReply } from '../chatGptMcp/toolFamilies';

import {
    MAX_STATUS_WAIT_SECONDS,
    type NodeCommandRequest,
    type NodeCommandRequests,
    UNKNOWN_REQUEST_ERROR,
} from './nodeCommandRequests';
import { NODE_SHELL_WAIT_FINISHED_PATH } from './nodeShellWaitFinished';

export const NODE_SHELL_TOOL_PREFIX = 'node-shell-';

const SUBMIT_KEYS = new Set([
    'host',
    'command',
    'context',
    'actionDescription',
    'expectedOutcome',
]);
const STATUS_KEYS = new Set([
    'requestId',
    'waitSeconds',
]);
const STOP_KEYS = new Set(['requestId']);

export const NODE_SHELL_TOOL_DEFINITIONS: Readonly<Record<string, ToolDefinition>> = {
    submit: {
        title: 'Ask to run a command on a cluster node',
        description: [
            'Asks the owner in Telegram to approve one shell command on the specified cluster node. The request expires after two hours if it is still awaiting approval.',
            'Another LLM first checks whether the command does exactly what the context, action and expected outcome say, and the owner sees its verdict, so describe every effect of the command.',
            'Returns a requestId. Call status with the requestId and waitSeconds until request.status.type is completed.',
            'Submit each command only once, even if the request is rejected or expires.',
        ].join(' '),
        inputSchema: {
            type: 'object',
            properties: {
                host: {
                    type: 'string',
                    description: 'The cluster node hostname, such as hetzner.',
                },
                command: {
                    type: 'string',
                    description: `The shell command, at most ${NODE_SHELL_MAX_COMMAND_BYTES} bytes and without NUL bytes.`,
                },
                context: {
                    type: 'string',
                    description: 'The purpose of the overall work. One short sentence, at most 128 characters. Example: Diagnose intermittent VPN transfer stalls.',
                },
                actionDescription: {
                    type: 'string',
                    description: 'Concisely, what this command does. Example: Read current TCP socket statistics on the home node.',
                },
                expectedOutcome: {
                    type: 'string',
                    description: 'Concisely, the result expected from this command. Example: Socket counters showing retransmissions and connection states.',
                },
            },
            required: [
                'host',
                'command',
                'context',
                'actionDescription',
                'expectedOutcome',
            ],
            additionalProperties: false,
        },
        annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    },
    status: {
        title: 'Read the status of a node command request',
        description: [
            'The returned request.status.type is pending_approval, execution, or completed.',
            'An unknown requestId is an error: cluster-helper forgets every request when it restarts, so the outcome is unknown; if the command may have been approved, check on the node whether it ran before submitting it again.',
            'When the type is completed, request.status includes finishedAt and a completionReason of succeeded, failed, stopped, user_rejected, or approval_expired.',
            'A command that exits on its own succeeds with exit code 0 and fails with a nonzero exit code.',
            'An approval message that could not be delivered also completes with failed and a diagnostic error.',
            'Completed status also includes exitCode, signal, stdout, stderr, outputTruncated, and error when available.',
            `Set waitSeconds to wait up to ${MAX_STATUS_WAIT_SECONDS} seconds for a status change.`,
            'Completed results are available for up to one hour.',
            `A background shell cannot call MCP tools. To wait there, loop on POST https://mcp.senaev.com${NODE_SHELL_WAIT_FINISHED_PATH} with the JSON body {"requestId": "<id>"}: it needs no sign-in, holds each call for up to ${MAX_STATUS_WAIT_SECONDS} seconds and answers only {"finished": boolean}, or HTTP 404 with an error for an unknown requestId. When it answers true, call status to read the result.`,
        ].join(' '),
        inputSchema: {
            type: 'object',
            properties: {
                requestId: {
                    type: 'string',
                    description: 'The requestId that submit returned.',
                },
                waitSeconds: {
                    type: 'integer',
                    minimum: 0,
                    maximum: MAX_STATUS_WAIT_SECONDS,
                    description: 'How long to wait for a change of a status that is not final; 0 when not given.',
                },
            },
            required: ['requestId'],
            additionalProperties: false,
        },
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    },
    stop: {
        title: 'Stop a running node command',
        description: [
            'Stops a running node command by requestId without another Telegram approval.',
            'The outcome is stopped when the stop is confirmed, not_running when the execution has already ended, or not_found when there is no execution for the requestId.',
            'Call status with the requestId for the final result.',
        ].join(' '),
        inputSchema: {
            type: 'object',
            properties: {
                requestId: {
                    type: 'string',
                    description: 'The requestId that submit returned.',
                },
            },
            required: ['requestId'],
            additionalProperties: false,
        },
        annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: true,
        },
    },
};

function error(message: string): ToolReply {
    return {
        isError: true,
        body: {
            status: 'error',
            message,
        },
    };
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
    return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

function findUnknownKey(args: JsonObject, keys: ReadonlySet<string>): string | undefined {
    return getObjectKeys(args).find((key) => !keys.has(key));
}

function parseSubmitArguments(args: unknown): NodeCommandRequest | string {
    if (!isObject(args)) {
        return 'The arguments must be an object';
    }

    const unknownKey = findUnknownKey(args, SUBMIT_KEYS);

    if (unknownKey !== undefined) {
        return `Unknown argument "${unknownKey}"`;
    }

    const {
        host, command, context, actionDescription, expectedOutcome,
    } = args;

    if (!isNonEmptyString(host)) {
        return '"host" must be a non-empty string';
    }

    if (!isNodeShellCommandText(command)) {
        return `"command" must be a string of 1-${NODE_SHELL_MAX_COMMAND_BYTES} bytes without NUL bytes`;
    }

    if (!isNonEmptyString(context) || !isNonEmptyString(actionDescription) || !isNonEmptyString(expectedOutcome)) {
        return '"context", "actionDescription" and "expectedOutcome" must be non-empty strings';
    }

    return {
        host,
        command,
        context,
        actionDescription,
        expectedOutcome,
    };
}

export function createNodeShellToolFamily({
    requests,
}: { requests: Pick<NodeCommandRequests, 'submit' | 'status' | 'stop'> }): ToolFamily {
    return {
        prefix: NODE_SHELL_TOOL_PREFIX,
        definitions: NODE_SHELL_TOOL_DEFINITIONS,
        backendName: 'The node command approval',
        call: async (toolName, args) => {
            if (toolName === 'submit') {
                const parsed = parseSubmitArguments(args);

                if (isString(parsed)) {
                    return error(parsed);
                }

                return {
                    isError: false,
                    body: {
                        status: 'ok',
                        request: requests.submit(parsed),
                    },
                };
            }

            if (toolName !== 'status' && toolName !== 'stop') {
                return error(`Unknown tool ${toolName}`);
            }

            if (!isObject(args)) {
                return error('The arguments must be an object with "requestId"');
            }

            const unknownKey = findUnknownKey(args, toolName === 'stop' ? STOP_KEYS : STATUS_KEYS);

            if (unknownKey !== undefined) {
                return error(`Unknown argument "${unknownKey}"`);
            }

            const { requestId, waitSeconds = 0 } = args;

            if (!isNonEmptyString(requestId)) {
                return error('"requestId" must be a non-empty string');
            }

            if (toolName === 'stop') {
                if (!isNodeShellExecutionId(requestId)) {
                    return error('"requestId" must be a valid node command request ID');
                }

                const outcome = await requests.stop(requestId);

                return {
                    isError: false,
                    body: {
                        status: 'ok',
                        requestId,
                        outcome,
                    },
                };
            }

            if (!isIntegerInRange(waitSeconds, 0, MAX_STATUS_WAIT_SECONDS)) {
                return error(`"waitSeconds" must be an integer from 0 to ${MAX_STATUS_WAIT_SECONDS}`);
            }

            const request = await requests.status(requestId, waitSeconds);

            if (request.status.type === 'not_found') {
                return error(UNKNOWN_REQUEST_ERROR);
            }

            return {
                isError: false,
                body: {
                    status: 'ok',
                    request,
                },
            };
        },
    };
}
