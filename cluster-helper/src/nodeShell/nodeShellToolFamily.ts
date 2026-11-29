import {
    isNodeShellCommandText, isNodeShellTimeoutSeconds, NODE_SHELL_MAX_COMMAND_BYTES, NODE_SHELL_MAX_TIMEOUT_SECONDS,
} from 'senaev-utils/src/nodeShell/nodeShellContract';
import type { ToolDefinition } from 'senaev-utils/src/toolServer/toolDefinition';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import type { ToolFamily, ToolReply } from '../chatGptMcp/toolFamilies';

import {
    MAX_STATUS_WAIT_SECONDS,
    type NodeCommandRequest,
    type NodeCommandRequests,
} from './nodeCommandRequests';

export const NODE_SHELL_TOOL_PREFIX = 'node-shell-';

const SUBMIT_KEYS = new Set([
    'host',
    'command',
    'timeoutSeconds',
    'context',
    'actionDescription',
    'expectedOutcome',
]);
const STATUS_KEYS = new Set([
    'requestId',
    'waitSeconds',
]);

export const NODE_SHELL_TOOL_DEFINITIONS: Readonly<Record<string, ToolDefinition>> = {
    submit: {
        title: 'Ask to run a command on a cluster node',
        description: [
            'Asks the owner in Telegram to approve one shell command on the specified cluster node. The request expires after ten minutes if it is still awaiting approval.',
            'Returns a requestId. Call status with the requestId and waitSeconds until it returns completed.',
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
                    description: `The shell command, at most ${NODE_SHELL_MAX_COMMAND_BYTES} bytes.`,
                },
                timeoutSeconds: {
                    type: 'integer',
                    minimum: 1,
                    maximum: NODE_SHELL_MAX_TIMEOUT_SECONDS,
                    description: 'How long the command may run after the approval.',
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
                'timeoutSeconds',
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
            'Returns not_found, pending_approval, execution, or completed for a request from submit.',
            'A completed request has a completionReason of succeeded, failed, user_rejected, or approval_expired.',
            'An exit code of 0 means the command succeeded. A nonzero exit code or an execution error means it failed. Results include exitCode, stdout, stderr, and error when available.',
            `Set waitSeconds to wait up to ${MAX_STATUS_WAIT_SECONDS} seconds for a status change.`,
            'Completed results are available for up to one hour.',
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

function findUnknownKey(args: Record<string, unknown>, keys: ReadonlySet<string>): string | undefined {
    return Object.keys(args).find((key) => !keys.has(key));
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
        host, command, timeoutSeconds, context, actionDescription, expectedOutcome,
    } = args;

    if (!isNonEmptyString(host)) {
        return '"host" must be a non-empty string';
    }

    if (!isNodeShellCommandText(command)) {
        return `"command" must be a string of 1-${NODE_SHELL_MAX_COMMAND_BYTES} bytes`;
    }

    if (!isNodeShellTimeoutSeconds(timeoutSeconds)) {
        return `"timeoutSeconds" must be an integer from 1 to ${NODE_SHELL_MAX_TIMEOUT_SECONDS}`;
    }

    if (!isNonEmptyString(context) || !isNonEmptyString(actionDescription) || !isNonEmptyString(expectedOutcome)) {
        return '"context", "actionDescription" and "expectedOutcome" must be non-empty strings';
    }

    return {
        host,
        command,
        timeoutSeconds,
        context,
        actionDescription,
        expectedOutcome,
    };
}

/** The node-shell-* tools for one OAuth client, which reads only the status of its own requests. */
export function createNodeShellToolFamily({
    requests, clientId,
}: { requests: Pick<NodeCommandRequests, 'submit' | 'status'>; clientId: string }): ToolFamily {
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
                        request: await requests.submit(clientId, parsed),
                    },
                };
            }

            if (toolName !== 'status') {
                return error(`Unknown tool ${toolName}`);
            }

            if (!isObject(args)) {
                return error('The arguments must be an object with "requestId"');
            }

            const unknownKey = findUnknownKey(args, STATUS_KEYS);

            if (unknownKey !== undefined) {
                return error(`Unknown argument "${unknownKey}"`);
            }

            const { requestId, waitSeconds = 0 } = args;

            if (!isNonEmptyString(requestId)) {
                return error('"requestId" must be a non-empty string');
            }

            if (!isIntegerInRange(waitSeconds, 0, MAX_STATUS_WAIT_SECONDS)) {
                return error(`"waitSeconds" must be an integer from 0 to ${MAX_STATUS_WAIT_SECONDS}`);
            }

            return {
                isError: false,
                body: {
                    status: 'ok',
                    request: await requests.status(clientId, requestId, waitSeconds),
                },
            };
        },
    };
}
