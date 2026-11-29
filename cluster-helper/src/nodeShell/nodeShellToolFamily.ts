import type { ToolDefinition } from 'senaev-utils/src/toolServer/toolDefinition';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import type { ToolFamily, ToolReply } from '../chatGptMcp/toolFamilies';

import {
    MAX_APPROVAL_TTL_SECONDS,
    MAX_STATUS_WAIT_SECONDS,
    type NodeCommandRequest,
    type NodeCommandRequests,
} from './nodeCommandRequests';

export const NODE_SHELL_TOOL_PREFIX = 'node-shell-';

// The limits of node-shell (`node-shell/src/executionManager.ts`, `registerExecutionRoutes.ts`).
const MAX_TIMEOUT_SECONDS = 3600;
const MAX_COMMAND_BYTES = 16 * 1024;

const SUBMIT_KEYS = new Set([
    'host',
    'command',
    'timeoutSeconds',
    'approvalTtlSeconds',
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
            'Asks the owner in Telegram to approve one shell command, run as root on one node of the cluster.',
            'Returns a requestId once the Telegram message is posted. Call status with the requestId and waitSeconds until it returns completed or not_found.',
            'The owner approves this exact command on this exact host, once: a call that succeeded must not be repeated, and a rejected or expired request is not retried.',
            'The command runs with /bin/sh -c in a systemd unit, which is stopped at timeoutSeconds. There is no terminal and no input.',
        ].join(' '),
        inputSchema: {
            type: 'object',
            properties: {
                host: {
                    type: 'string',
                    description: 'The node: its `vps` label, which is also its Tailscale hostname, e.g. hetzner.',
                },
                command: {
                    type: 'string',
                    description: `The shell command, at most ${MAX_COMMAND_BYTES} bytes.`,
                },
                timeoutSeconds: {
                    type: 'integer',
                    minimum: 1,
                    maximum: MAX_TIMEOUT_SECONDS,
                    description: 'How long the command may run after the approval.',
                },
                approvalTtlSeconds: {
                    type: 'integer',
                    minimum: 1,
                    maximum: MAX_APPROVAL_TTL_SECONDS,
                    description: `How long the owner may take to approve; ${MAX_APPROVAL_TTL_SECONDS} when not given.`,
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
            'An exit code of 0 succeeds. A nonzero exit code or executor error fails. Results include exitCode, stdout, stderr, and error when available.',
            `With waitSeconds (at most ${MAX_STATUS_WAIT_SECONDS}), waits that long for a change. It only reads: calling it again is always safe.`,
            'A final result is kept for 1 hour, and every request is lost when cluster-helper restarts.',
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
        host, command, timeoutSeconds, approvalTtlSeconds = MAX_APPROVAL_TTL_SECONDS, context, actionDescription, expectedOutcome,
    } = args;

    if (!isNonEmptyString(host)) {
        return '"host" must be a non-empty string';
    }

    if (!isNonEmptyString(command) || Buffer.byteLength(command) > MAX_COMMAND_BYTES) {
        return `"command" must be a string of 1-${MAX_COMMAND_BYTES} bytes`;
    }

    if (!isIntegerInRange(timeoutSeconds, 1, MAX_TIMEOUT_SECONDS)) {
        return `"timeoutSeconds" must be an integer from 1 to ${MAX_TIMEOUT_SECONDS}`;
    }

    if (!isIntegerInRange(approvalTtlSeconds, 1, MAX_APPROVAL_TTL_SECONDS)) {
        return `"approvalTtlSeconds" must be an integer from 1 to ${MAX_APPROVAL_TTL_SECONDS}`;
    }

    if (!isNonEmptyString(context) || !isNonEmptyString(actionDescription) || !isNonEmptyString(expectedOutcome)) {
        return '"context", "actionDescription" and "expectedOutcome" must be non-empty strings';
    }

    return {
        host,
        command,
        timeoutSeconds,
        approvalTtlSeconds,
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
