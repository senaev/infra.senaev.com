import { randomUUID } from 'node:crypto';

import type { FastifyBaseLogger } from 'fastify';
import type { NodeShellCommand, NodeShellExecutionOutput } from 'senaev-utils/src/nodeShell/nodeShellContract';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';

import { type ApprovalDecision, formatApprovalMessage } from './approvalMessage';
import type { NodeShellApi, NodeShellExecutionResult } from './nodeShellApi';

export const MAX_APPROVAL_TTL_SECONDS = 10 * 60;
export const MAX_STATUS_WAIT_SECONDS = 25;
const RESULT_RETENTION_MS = 60 * 60 * 1000;
const POLL_INTERVAL_MS = 2000;
// node-shell ends a command at most 70 s after its timeout; more than that, it lost the command.
const RESULT_GRACE_MS = 2 * 60 * 1000;

/** What the agent asks for; the user approves exactly this. */
export type NodeCommandRequest = NodeShellCommand & {
    approvalTtlSeconds: number;
    context: string;
    actionDescription: string;
    expectedOutcome: string;
};

type CommandOutput = Partial<NodeShellExecutionOutput>;

type CommandCompletion = CommandOutput & {
    completionReason: 'succeeded' | 'failed' | 'user_rejected' | 'approval_expired';
    error?: string;
};

export type NodeCommandState = {
    requestId: string;
    host: string;
    createdAt: string;
    expiresAt: string;
} & (
    | { status: 'pending_approval' | 'execution' }
    | (CommandCompletion & { status: 'completed'; finishedAt: string })
);

type NodeCommandStatusResult = NodeCommandState | {
    requestId: string;
    status: 'not_found';
};

/** The Telegram message of a request, in the private chat with the owner. */
export type ApprovalMessages = {
    /** Posts the message with the Approve and Reject buttons; returns its message ID. */
    post: (text: string, requestId: string) => Promise<number>;
    /** Rewrites the message, without the buttons. */
    rewrite: (messageId: number, text: string) => Promise<void>;
};

type Entry = {
    /** The OAuth client that submitted it: only that client reads its status. */
    clientId: string;
    request: NodeCommandRequest;
    state: NodeCommandState;
    messageId?: number;
    expiryTimer: NodeJS.Timeout;
    /** Resolves at the next change of `state`, for the long poll of `status`. */
    changed: Promise<void>;
    notifyChange: () => void;
};

function createChange(): Pick<Entry, 'changed' | 'notifyChange'> {
    let notifyChange!: () => void;
    const changed = new Promise<void>((resolve) => {
        notifyChange = resolve;
    });

    return {
        changed,
        notifyChange,
    };
}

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
    private readonly messages: ApprovalMessages;
    private readonly logger: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;

    public constructor({
        nodeShell, messages, logger,
    }: {
        nodeShell: NodeShellApi;
        messages: ApprovalMessages;
        logger: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
    }) {
        this.nodeShell = nodeShell;
        this.messages = messages;
        this.logger = logger;
    }

    /** Asks the owner in Telegram and returns the request state once the message is posted. */
    public async submit(clientId: string, request: NodeCommandRequest): Promise<NodeCommandState> {
        const requestId = randomUUID();
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + request.approvalTtlSeconds * 1000);
        const entry: Entry = {
            clientId,
            request,
            state: {
                requestId,
                host: request.host,
                status: 'pending_approval',
                createdAt: createdAt.toISOString(),
                expiresAt: expiresAt.toISOString(),
            },
            expiryTimer: setTimeout(() => this.expire(requestId), request.approvalTtlSeconds * 1000).unref(),
            ...createChange(),
        };

        // Before the message is posted: a button pressed at once finds the request.
        this.entries.set(requestId, entry);

        try {
            entry.messageId = await this.messages.post(formatApprovalMessage({
                requestId,
                request,
                expiresAt,
                outcome: undefined,
            }), requestId);
        } catch (error) {
            clearTimeout(entry.expiryTimer);
            this.entries.delete(requestId);
            throw error;
        }

        this.logger.info({
            requestId,
            host: request.host,
            timeoutSeconds: request.timeoutSeconds,
        }, '🙋 Node command waits for approval');

        return entry.state;
    }

    /**
     * The state of a request of this client; with `waitSeconds`, waits that long for a change
     * of an active state. Returns `not_found` for an unknown request or another client's.
     */
    public async status(clientId: string, requestId: string, waitSeconds: number): Promise<NodeCommandStatusResult> {
        const entry = this.entries.get(requestId);
        const notFound = {
            requestId,
            status: 'not_found',
        } as const;

        if (entry?.clientId !== clientId) {
            return notFound;
        }

        if (waitSeconds > 0 && entry.state.status !== 'completed') {
            await Promise.race([
                entry.changed,
                delay(waitSeconds * 1000),
            ]);
        }

        return this.entries.get(requestId)?.state ?? notFound;
    }

    /** The owner pressed a button; returns the notice to show in Telegram. */
    public decide(requestId: string, decision: ApprovalDecision): string {
        const entry = this.entries.get(requestId);

        if (entry === undefined) {
            return 'This request is no longer known';
        }

        if (entry.state.status === 'completed') {
            return `This request has already finished (${entry.state.completionReason.replaceAll('_', ' ')})`;
        }

        if (entry.state.status === 'execution') {
            return 'This request is already running';
        }

        if (Date.now() >= Date.parse(entry.state.expiresAt)) {
            this.expire(requestId);

            return 'The approval has expired';
        }

        clearTimeout(entry.expiryTimer);
        this.logger.info({
            requestId,
            host: entry.request.host,
            decision,
        }, '🧑‍⚖️ Node command decided');

        if (decision === 'reject') {
            this.finish(entry, { completionReason: 'user_rejected' }, '❌ Rejected.');

            return '❌ Rejected';
        }

        this.update(entry, {
            ...entry.state,
            status: 'execution',
        }, '✅ Approved, running…');
        void this.run(entry);

        return '✅ Approved';
    }

    private async run(entry: Entry): Promise<void> {
        const { requestId } = entry.state;
        const {
            host, command, timeoutSeconds,
        } = entry.request;
        let started;

        try {
            started = await this.nodeShell.startExecution(requestId, {
                host,
                command,
                timeoutSeconds,
            });
        } catch (error) {
            this.logger.error({
                err: wrapError(error),
                requestId,
            }, '❌ Failed to send a node command to node-shell');
            this.fail(entry, `node-shell could not be reached, so the command may or may not have started: ${stringifyUnknownError(error)}`);

            return;
        }

        if (started.kind === 'refused') {
            this.fail(entry, `node-shell refused the command: ${started.message}`);

            return;
        }

        const deadline = Date.now() + timeoutSeconds * 1000 + RESULT_GRACE_MS;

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

        if (execution.status === 'completed') {
            this.finish(entry, {
                completionReason: execution.exitCode === 0 ? 'succeeded' : 'failed',
                ...output,
            }, `🏁 Completed, exit code ${String(execution.exitCode)}.`);

            return;
        }

        this.finish(entry, {
            completionReason: 'failed',
            ...output,
            error: execution.error ?? `node-shell reported the command as ${execution.status}`,
        }, '💥 Failed.');
    }

    private fail(entry: Entry, error: string): void {
        this.finish(entry, {
            completionReason: 'failed',
            error,
        }, '💥 Failed.');
    }

    private expire(requestId: string): void {
        const entry = this.entries.get(requestId);

        if (entry?.state.status !== 'pending_approval') {
            return;
        }

        clearTimeout(entry.expiryTimer);
        this.finish(entry, { completionReason: 'approval_expired' }, '⌛ The approval expired.');
    }

    private finish(entry: Entry, completion: CommandCompletion, outcome: string): void {
        const state: NodeCommandState = {
            ...entry.state,
            ...completion,
            status: 'completed',
            finishedAt: new Date().toISOString(),
        };

        this.update(entry, state, outcome);
        this.logger.info({
            requestId: state.requestId,
            host: entry.request.host,
            status: state.status,
            completionReason: state.completionReason,
            exitCode: state.exitCode,
        }, '🏁 Node command request finished');

        // Kept for an hour so that the agent can read the result, then forgotten.
        setTimeout(() => this.entries.delete(state.requestId), RESULT_RETENTION_MS).unref();
    }

    private update(entry: Entry, state: NodeCommandState, outcome: string): void {
        entry.state = state;

        const { notifyChange } = entry;

        Object.assign(entry, createChange());
        notifyChange();
        this.rewriteMessage(entry, outcome);
    }

    private rewriteMessage(entry: Entry, outcome: string): void {
        const { messageId, request } = entry;
        const { requestId, expiresAt } = entry.state;

        if (messageId === undefined) {
            return;
        }

        this.messages.rewrite(messageId, formatApprovalMessage({
            requestId,
            request,
            expiresAt: new Date(expiresAt),
            outcome,
        })).catch((error: unknown) => {
            this.logger.error({
                err: wrapError(error),
                requestId,
            }, '❌ Failed to update the Telegram message of a node command');
        });
    }
}
