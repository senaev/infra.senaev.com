import { randomUUID } from 'node:crypto';

import type { FastifyBaseLogger } from 'fastify';
import type {
    NodeShellApi, NodeShellExecutionResult, StartExecutionResult, StopExecutionResult,
} from 'senaev-utils/src/nodeShell/nodeShellApi';
import {
    NODE_SHELL_MAX_TIMEOUT_SECONDS, type NodeShellCommand, type NodeShellExecutionOutput,
} from 'senaev-utils/src/nodeShell/nodeShellContract';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import type { TelegramEditableMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramEditableMessage';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import {
    approvalButtons, type ApprovalDecision, formatApprovalMessage,
} from './approvalMessage';
import type { CommandCheck } from './checkNodeCommand';

export const MAX_STATUS_WAIT_SECONDS = 25;
export const UNKNOWN_REQUEST_ERROR = 'Unknown requestId: cluster-helper forgets every request when it restarts and keeps a result for one hour. The outcome is unknown: if the command may have been approved, check on the node whether it ran before you submit it again.';
const APPROVAL_TTL_MS = 2 * 60 * 60 * 1000;
const RESULT_RETENTION_MS = 60 * 60 * 1000;
const POLL_INTERVAL_MS = 2000;
// node-shell's local wait process gets 70 extra seconds for shutdown and SSH overhead.
// Allow more time to receive the final result. A polling timeout leaves the command's outcome unknown.
const RESULT_GRACE_MS = 2 * 60 * 1000;

/** What the agent asks for; the user approves exactly this. */
export type NodeCommandRequest = Pick<NodeShellCommand, 'host' | 'command'> & {
    context: string;
    actionDescription: string;
    expectedOutcome: string;
};

type CommandOutput = Partial<NodeShellExecutionOutput>;

type CommandCompletion = CommandOutput & {
    completionReason: 'succeeded' | 'failed' | 'stopped' | 'user_rejected' | 'approval_expired';
    error?: string;
};

type NodeCommandStatus =
    | { type: 'pending_approval' }
    | { type: 'execution' }
    | (CommandCompletion & { type: 'completed'; finishedAt: string });

export type NodeCommandState = {
    requestId: string;
    host: string;
    createdAt: string;
    expiresAt: string;
    status: NodeCommandStatus;
};

type NodeCommandStatusResult = NodeCommandState | {
    requestId: string;
    status: { type: 'not_found' };
};

export type PostApprovalMessage = (parameters: {
    text: string;
    replyMarkup: InlineKeyboardMarkup;
    onSendError: () => void;
}) => TelegramEditableMessage;

export type CheckCommand = (request: NodeCommandRequest) => Promise<CommandCheck>;

type Entry = {
    request: NodeCommandRequest;
    /** `undefined` while the check runs. */
    check: CommandCheck | undefined;
    state: NodeCommandState;
    message: TelegramEditableMessage;
    expiryTimer: NodeJS.Timeout;
    starting: Promise<StartExecutionResult> | undefined;
    statusWaiters: Set<() => void>;
};

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, ms).unref();
    });
}

function outputOf({
    exitCode, signal, stdout, stderr, outputTruncated,
}: NodeShellExecutionResult): CommandOutput {
    return {
        ...exitCode !== undefined && { exitCode },
        ...signal !== undefined && { signal },
        ...stdout !== undefined && { stdout },
        ...stderr !== undefined && { stderr },
        ...outputTruncated !== undefined && { outputTruncated },
    };
}

/**
 * The node command requests, in memory only: a restart of cluster-helper forgets them all.
 * A request runs once because the user approves it once; nothing here resends or retries it.
 */
export class NodeCommandRequests {
    private readonly entries = new Map<string, Entry>();
    private readonly nodeShell: NodeShellApi;
    private readonly postApprovalMessage: PostApprovalMessage;
    private readonly checkCommand: CheckCommand;
    private readonly logger: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;

    public constructor({
        nodeShell, postApprovalMessage, checkCommand, logger,
    }: {
        nodeShell: NodeShellApi;
        postApprovalMessage: PostApprovalMessage;
        /** Whether the command matches its explanation; never throws. */
        checkCommand: CheckCommand;
        logger: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
    }) {
        this.nodeShell = nodeShell;
        this.postApprovalMessage = postApprovalMessage;
        this.checkCommand = checkCommand;
        this.logger = logger;
    }

    /** Starts sending the approval message and returns the request state immediately. */
    public submit(request: NodeCommandRequest): NodeCommandState {
        const requestId = randomUUID();
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + APPROVAL_TTL_MS);
        const text = formatApprovalMessage({
            request,
            check: undefined,
            expiresAt,
            outcome: undefined,
            stdout: undefined,
        });

        // No buttons until the check ends, so the owner sees its verdict before deciding.
        const message = this.postApprovalMessage({
            text,
            replyMarkup: { inline_keyboard: [] },
            onSendError: () => this.failApprovalDelivery(requestId),
        });
        const entry: Entry = {
            request,
            check: undefined,
            state: {
                requestId,
                host: request.host,
                status: { type: 'pending_approval' },
                createdAt: createdAt.toISOString(),
                expiresAt: expiresAt.toISOString(),
            },
            message,
            expiryTimer: setTimeout(() => this.expire(requestId), APPROVAL_TTL_MS).unref(),
            starting: undefined,
            statusWaiters: new Set(),
        };

        this.entries.set(requestId, entry);

        this.logger.info({
            requestId,
            host: request.host,
        }, '🙋 Node command waits for approval');

        void this.check(entry);

        return entry.state;
    }

    /**
     * Returns the current state, waiting up to `waitSeconds` for an active request to change.
     * Returns `not_found` for an unknown request.
     */
    public async status(requestId: string, waitSeconds: number): Promise<NodeCommandStatusResult> {
        const entry = this.entries.get(requestId);
        const notFound = {
            requestId,
            status: { type: 'not_found' },
        } as const;

        if (entry === undefined) {
            return notFound;
        }

        if (waitSeconds > 0 && entry.state.status.type !== 'completed') {
            await new Promise<void>((resolve) => {
                const finishWaiting = () => {
                    clearTimeout(timer);
                    entry.statusWaiters.delete(finishWaiting);
                    resolve();
                };
                const timer = setTimeout(finishWaiting, waitSeconds * 1000).unref();

                entry.statusWaiters.add(finishWaiting);
            });
        }

        return this.entries.get(requestId)?.state ?? notFound;
    }

    /** Stops the running execution for this request ID. */
    public async stop(requestId: string): Promise<StopExecutionResult> {
        const starting = this.entries.get(requestId)?.starting;

        // Let the executor register an in-flight start. A failed response can still mean it started.
        await starting?.catch(() => undefined);

        return this.nodeShell.stopExecution(requestId);
    }

    /**
     * Applies the owner's decision to a pending request. Returns `not_found` when there is no
     * such request, for example after a restart of cluster-helper: the caller tells the owner.
     */
    public decide(requestId: string, decision: ApprovalDecision): 'known' | 'not_found' {
        const entry = this.entries.get(requestId);

        if (entry === undefined) {
            this.logger.warn({
                requestId,
                decision,
            }, '👻 Decision for an unknown node command request');

            return 'not_found';
        }

        if (entry.state.status.type !== 'pending_approval') {
            return 'known';
        }

        if (Date.now() >= Date.parse(entry.state.expiresAt)) {
            this.expire(requestId);

            return 'known';
        }

        clearTimeout(entry.expiryTimer);
        this.logger.info({
            requestId,
            host: entry.request.host,
            decision,
        }, '🧑‍⚖️ Node command decided');

        if (decision === 'reject') {
            this.finish(entry, { completionReason: 'user_rejected' }, '❌ Rejected.', undefined);

            return 'known';
        }

        this.update(entry, { type: 'execution' }, '✅ Approved, running…', undefined);
        void this.run(entry);

        return 'known';
    }

    /** Shows the verdict of the check and the buttons, if the request still waits for them. */
    private async check(entry: Entry): Promise<void> {
        entry.check = await this.checkCommand(entry.request);
        this.logger.info({
            requestId: entry.state.requestId,
            verdict: entry.check.verdict,
        }, '🔎 Node command checked');

        if (entry.state.status.type === 'pending_approval') {
            // Without the buttons the owner cannot decide, so the request must not keep waiting.
            this.rewriteMessage({
                entry,
                outcome: undefined,
                stdout: undefined,
                onEditError: () => this.failApprovalDelivery(entry.state.requestId),
            });
        }
    }

    private async run(entry: Entry): Promise<void> {
        const { requestId } = entry.state;
        const { host, command } = entry.request;
        let started;

        try {
            entry.starting = this.nodeShell.startExecution(requestId, {
                host,
                command,
                timeoutSeconds: NODE_SHELL_MAX_TIMEOUT_SECONDS,
            });
            started = await entry.starting;
        } catch (error) {
            this.logger.error({
                err: wrapError(error),
                requestId,
            }, '❌ Failed to send a node command to node-shell');
            this.fail(entry, `node-shell could not be reached, so the command may or may not have started: ${stringifyUnknownError(error)}`);

            return;
        } finally {
            entry.starting = undefined;
        }

        if (started.kind === 'refused') {
            this.fail(entry, `node-shell refused the command: ${started.message}`);

            return;
        }

        const deadline = Date.now() + NODE_SHELL_MAX_TIMEOUT_SECONDS * 1000 + RESULT_GRACE_MS;

        while (Date.now() < deadline) {
            await delay(POLL_INTERVAL_MS);

            let execution: NodeShellExecutionResult | undefined;

            try {
                execution = await this.nodeShell.getExecution(requestId);
            } catch (error) {
                // node-shell is unreachable for a moment: the command goes on, so ask again.
                this.logger.warn({
                    err: wrapError(error),
                    requestId,
                }, '⚠️ Failed to read a node command from node-shell');
                continue;
            }

            if (execution === undefined) {
                this.fail(entry, 'node-shell does not know the command any more (it restarted); it may still run on the host');

                return;
            }

            if (execution.status !== 'running') {
                this.finishExecution(entry, execution);

                return;
            }
        }

        this.fail(entry, 'node-shell did not report the end of the command in time; it may still run on the host');
    }

    private finishExecution(entry: Entry, execution: NodeShellExecutionResult): void {
        const output = outputOf(execution);
        const stdout = execution.stdoutTail ?? output.stdout;

        if (execution.status === 'stopped') {
            this.finish(entry, {
                ...output,
                completionReason: 'stopped',
            }, '⏹️ Stopped.', stdout);

            return;
        }

        if (execution.status === 'completed') {
            this.finish(entry, {
                completionReason: execution.exitCode === 0 ? 'succeeded' : 'failed',
                ...output,
            }, `🏁 Completed, exit code ${String(execution.exitCode)}.`, stdout);

            return;
        }

        this.finish(entry, {
            completionReason: 'failed',
            ...output,
            error: execution.error ?? `node-shell reported the command as ${execution.status}`,
        }, '💥 Failed.', stdout);
    }

    private fail(entry: Entry, error: string): void {
        this.finish(entry, {
            completionReason: 'failed',
            error,
        }, '💥 Failed.', undefined);
    }

    private failApprovalDelivery(requestId: string): void {
        const entry = this.entries.get(requestId);

        if (entry?.state.status.type !== 'pending_approval') {
            return;
        }

        clearTimeout(entry.expiryTimer);
        this.fail(entry, 'Telegram could not deliver the approval message or its buttons.');
    }

    private expire(requestId: string): void {
        const entry = this.entries.get(requestId);

        if (entry?.state.status.type !== 'pending_approval') {
            return;
        }

        clearTimeout(entry.expiryTimer);
        this.finish(entry, { completionReason: 'approval_expired' }, '⌛ The approval expired.', undefined);
    }

    private finish(entry: Entry, completion: CommandCompletion, outcome: string, stdout: string | undefined): void {
        const { requestId } = entry.state;
        const status: NodeCommandStatus = {
            type: 'completed',
            ...completion,
            finishedAt: new Date().toISOString(),
        };

        this.update(entry, status, outcome, stdout);
        this.logger.info({
            requestId,
            host: entry.request.host,
            status: status.type,
            completionReason: status.completionReason,
            exitCode: status.exitCode,
        }, '🏁 Node command request finished');

        // Kept for an hour so that the agent can read the result, then forgotten.
        setTimeout(() => this.entries.delete(requestId), RESULT_RETENTION_MS).unref();
    }

    private update(entry: Entry, status: NodeCommandStatus, outcome: string, stdout: string | undefined): void {
        entry.state = {
            ...entry.state,
            status,
        };

        for (const finishWaiting of entry.statusWaiters) {
            finishWaiting();
        }

        this.rewriteMessage({
            entry,
            outcome,
            stdout,
            onEditError: undefined,
        });
    }

    private rewriteMessage({
        entry, outcome, stdout, onEditError,
    }: {
        entry: Entry;
        /** `undefined` while the request waits for approval, with its buttons. */
        outcome: string | undefined;
        stdout: string | undefined;
        onEditError: (() => void) | undefined;
    }): void {
        const { message, request } = entry;
        const { requestId, expiresAt } = entry.state;

        message.edit({
            text: formatApprovalMessage({
                request,
                check: entry.check,
                expiresAt: new Date(expiresAt),
                outcome,
                stdout,
            }),
            replyMarkup: outcome === undefined ? approvalButtons(requestId) : { inline_keyboard: [] },
        }).catch((error: unknown) => {
            this.logger.error({
                err: wrapError(error),
                requestId,
            }, '❌ Failed to update the Telegram message of a node command');
            onEditError?.();
        });
    }
}
