import type {
    NodeShellApi, NodeShellExecutionResult, StartExecutionResult,
} from 'senaev-utils/src/nodeShell/nodeShellApi';
import { NODE_SHELL_MAX_TIMEOUT_SECONDS, NODE_SHELL_STDOUT_PREVIEW_CHARACTERS } from 'senaev-utils/src/nodeShell/nodeShellContract';
import {
    afterEach, beforeEach, describe, expect, it, type Mock, type Mocked, vi,
} from 'vitest';

import { approvalButtons } from './approvalMessage';
import {
    type CheckCommand, type NodeCommandRequest, NodeCommandRequests, type PostApprovalMessage,
} from './nodeCommandRequests';

const NOW = new Date('2026-11-28T12:00:00.000Z');

const request: NodeCommandRequest = {
    host: 'hetzner',
    command: 'hostname',
    context: 'Check the node.',
    actionDescription: 'Prints the host name.',
    expectedOutcome: 'hetzner',
};

const completed: NodeShellExecutionResult = {
    status: 'completed',
    exitCode: 0,
    signal: null,
    stdout: 'hetzner\n',
    stderr: '',
    outputTruncated: false,
};

let nodeShell: Mocked<NodeShellApi>;
let postApprovalMessage: Mock<PostApprovalMessage>;
let approvalMessage: Mocked<ReturnType<PostApprovalMessage>>;
let checkCommand: Mock<CheckCommand>;
let requests: NodeCommandRequests;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    nodeShell = {
        startExecution: vi.fn<NodeShellApi['startExecution']>(() => Promise.resolve({ kind: 'started' })),
        getExecution: vi.fn<NodeShellApi['getExecution']>(() => Promise.resolve(completed)),
        stopExecution: vi.fn<NodeShellApi['stopExecution']>().mockResolvedValue('stopped'),
    };
    approvalMessage = {
        edit: vi.fn<ReturnType<PostApprovalMessage>['edit']>().mockResolvedValue(undefined),
    };
    postApprovalMessage = vi.fn<PostApprovalMessage>(() => approvalMessage);
    checkCommand = vi.fn<CheckCommand>().mockResolvedValue({ verdict: 'matches' });
    requests = new NodeCommandRequests({
        nodeShell,
        postApprovalMessage,
        checkCommand,
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    });
});

afterEach(() => {
    vi.useRealTimers();
});

function submit() {
    const { requestId } = requests.submit(request);

    return requestId;
}

describe('NodeCommandRequests', () => {
    it('posts the exact command without buttons and immediately returns a pending request', () => {
        const state = requests.submit(request);

        expect(state).toMatchObject({
            host: 'hetzner',
            status: { type: 'pending_approval' },
            createdAt: NOW.toISOString(),
            expiresAt: '2026-11-28T14:00:00.000Z',
        });
        expect(postApprovalMessage).toHaveBeenCalledWith({
            text: expect.stringMatching(/🔎 Running…[\s\S]*```\nhostname\n```/u),
            replyMarkup: { inline_keyboard: [] },
            onSendError: expect.any(Function),
        });
        expect(checkCommand).toHaveBeenCalledWith(request);
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });

    it('shows the verdict of the check with the buttons when the check ends', async () => {
        const check = Promise.withResolvers<Awaited<ReturnType<CheckCommand>>>();

        checkCommand.mockReturnValueOnce(check.promise);
        const requestId = submit();

        expect(approvalMessage.edit).not.toHaveBeenCalled();

        check.resolve({
            verdict: 'does_not_match',
            reason: 'It deletes files.',
        });
        await vi.advanceTimersByTimeAsync(0);

        expect(approvalMessage.edit).toHaveBeenCalledWith({
            text: expect.stringContaining('🛑 Does not match: It deletes files\\.'),
            replyMarkup: approvalButtons(requestId),
        });
    });

    it('fails the request when Telegram cannot show the buttons', async () => {
        approvalMessage.edit.mockRejectedValueOnce(new Error('Telegram 502'));
        const requestId = submit();

        await vi.advanceTimersByTimeAsync(0);
        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'failed',
                error: 'Telegram could not deliver the approval message or its buttons.',
            },
        });
    });

    it('keeps the buttons away when the request ended before its check', async () => {
        const check = Promise.withResolvers<Awaited<ReturnType<CheckCommand>>>();

        checkCommand.mockReturnValueOnce(check.promise);
        submit();
        postApprovalMessage.mock.lastCall?.[0].onSendError();
        approvalMessage.edit.mockClear();

        check.resolve({ verdict: 'matches' });
        await vi.advanceTimersByTimeAsync(0);

        expect(approvalMessage.edit).not.toHaveBeenCalled();
    });

    it('passes the full approval text to Telegram for a long explanation', () => {
        const actionDescription = 'x'.repeat(33_000);
        const state = requests.submit({
            ...request,
            actionDescription,
        });

        expect(state.status).toEqual({ type: 'pending_approval' });
        expect(postApprovalMessage).toHaveBeenCalledWith({
            text: expect.stringContaining(actionDescription),
            replyMarkup: { inline_keyboard: [] },
            onSendError: expect.any(Function),
        });
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });

    it('completes a pending request when Telegram cannot deliver it', async () => {
        const requestId = submit();
        const waiting = requests.status(requestId, 25);

        postApprovalMessage.mock.lastCall?.[0].onSendError();

        await expect(waiting).resolves.toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'failed',
                error: 'Telegram could not deliver the approval message or its buttons.',
            },
        });
        const timerCount = vi.getTimerCount();

        expect(timerCount).toBe(1);
        requests.decide(requestId, 'approve');
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });

    it('runs a command approved after the old deadline once and keeps its result', async () => {
        const requestId = submit();

        await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
        requests.decide(requestId, 'approve');
        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(2000);

        expect(nodeShell.startExecution).toHaveBeenCalledWith(requestId, {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: NODE_SHELL_MAX_TIMEOUT_SECONDS,
        });
        const state = await requests.status(requestId, 25);

        expect(state).toEqual({
            requestId,
            host: 'hetzner',
            createdAt: NOW.toISOString(),
            expiresAt: '2026-11-28T14:00:00.000Z',
            status: {
                type: 'completed',
                completionReason: 'succeeded',
                exitCode: 0,
                signal: null,
                stdout: 'hetzner\n',
                stderr: '',
                outputTruncated: false,
                finishedAt: '2026-11-28T12:15:02.000Z',
            },
        });
        requests.decide(requestId, 'approve');
        expect(nodeShell.startExecution).toHaveBeenCalledOnce();
        expect(approvalMessage.edit).toHaveBeenLastCalledWith({
            text: expect.stringContaining('Completed, exit code 0\\.\n\n```\nhetzner\n\n```'),
            replyMarkup: { inline_keyboard: [] },
        });
    });

    it('previews the stdout tail in Telegram when the captured output was truncated', async () => {
        // Four code points per repeat, so the preview is exactly the limit long.
        const preview = '```🚀'.repeat(NODE_SHELL_STDOUT_PREVIEW_CHARACTERS / 4);

        nodeShell.getExecution.mockResolvedValueOnce({
            ...completed,
            stdout: 'captured prefix',
            stdoutTail: `earlier ${preview}`,
            outputTruncated: true,
        });

        const requestId = submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(2000);

        const state = await requests.status(requestId, 0);
        const completionText = [
            'Completed, exit code 0\\.',
            '',
            '````',
            preview,
            '````',
        ].join('\n');

        expect(state.status).toMatchObject({
            stdout: 'captured prefix',
            outputTruncated: true,
        });
        expect(state.status).not.toHaveProperty('stdoutTail');
        expect(approvalMessage.edit).toHaveBeenLastCalledWith({
            text: expect.stringContaining(completionText),
            replyMarkup: { inline_keyboard: [] },
        });
    });

    it('returns not_found for an unknown request ID', async () => {
        const state = await requests.status('unknown', 0);

        expect(state).toEqual({
            requestId: 'unknown',
            status: { type: 'not_found' },
        });
    });

    it('tells that a decision is for an unknown request, and that a known one is known', () => {
        const requestId = submit();

        const unknownDecision = requests.decide('unknown', 'approve');
        const rejection = requests.decide(requestId, 'reject');
        const lateApproval = requests.decide(requestId, 'approve');

        expect(unknownDecision).toBe('not_found');
        expect(rejection).toBe('known');
        expect(lateApproval).toBe('known');
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });

    it('keeps a rejection if a Telegram delivery error comes later', async () => {
        const requestId = submit();

        requests.decide(requestId, 'reject');
        postApprovalMessage.mock.lastCall?.[0].onSendError();
        await vi.advanceTimersByTimeAsync(10_000);

        expect(nodeShell.startExecution).not.toHaveBeenCalled();
        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'user_rejected',
            },
        });
        expect(approvalMessage.edit).toHaveBeenCalledWith({
            text: expect.stringContaining('Rejected'),
            replyMarkup: { inline_keyboard: [] },
        });
    });

    it('waits for an in-flight start before stopping and reports the final result', async () => {
        const start = Promise.withResolvers<StartExecutionResult>();

        nodeShell.startExecution.mockReturnValueOnce(start.promise);
        nodeShell.getExecution.mockResolvedValueOnce({
            status: 'stopped',
            stdout: 'partial output',
        });

        const requestId = submit();

        requests.decide(requestId, 'approve');
        const stop = requests.stop(requestId);

        await vi.advanceTimersByTimeAsync(0);
        expect(nodeShell.stopExecution).not.toHaveBeenCalled();

        start.resolve({ kind: 'started' });
        await expect(stop).resolves.toBe('stopped');
        expect(nodeShell.stopExecution).toHaveBeenCalledExactlyOnceWith(requestId);

        await vi.advanceTimersByTimeAsync(2000);
        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'stopped',
                stdout: 'partial output',
            },
        });
        expect(approvalMessage.edit).toHaveBeenLastCalledWith({
            text: expect.stringContaining('⏹️ Stopped'),
            replyMarkup: { inline_keyboard: [] },
        });
    });

    it('expires an unapproved request after two hours and refuses a late approval', async () => {
        const requestId = submit();

        await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000 - 1);
        const beforeExpiry = await requests.status(requestId, 0);

        expect(beforeExpiry).toMatchObject({
            status: { type: 'pending_approval' },
        });
        await vi.advanceTimersByTimeAsync(1);

        const afterExpiry = await requests.status(requestId, 0);

        expect(afterExpiry).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'approval_expired',
            },
        });
        requests.decide(requestId, 'approve');
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });

    it('does not send a command again when node-shell could not be reached', async () => {
        nodeShell.startExecution.mockRejectedValue(new Error('connect ECONNREFUSED'));

        const requestId = submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(10_000);

        expect(nodeShell.startExecution).toHaveBeenCalledOnce();
        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'failed',
                error: 'node-shell could not be reached, so the command may or may not have started: connect ECONNREFUSED',
            },
        });
    });

    it('fails a command that node-shell refused', async () => {
        nodeShell.startExecution.mockResolvedValue({
            kind: 'refused',
            message: 'Another command is running; try again later',
        });

        const requestId = submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(0);

        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'failed',
                error: 'node-shell refused the command: Another command is running; try again later',
            },
        });
    });

    it('waits through a moment when node-shell cannot be read, and fails when it forgot the command', async () => {
        nodeShell.getExecution
            .mockRejectedValueOnce(new Error('timeout'))
            .mockResolvedValueOnce({ status: 'running' })
            .mockResolvedValueOnce(undefined);

        const requestId = submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(6000);

        expect(nodeShell.getExecution).toHaveBeenCalledTimes(3);
        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'failed',
                error: 'node-shell does not know the command any more (it restarted); it may still run on the host',
            },
        });
    });

    it('reports a command that node-shell saw fail, with its output', async () => {
        nodeShell.getExecution.mockResolvedValue({
            status: 'failed',
            exitCode: null,
            signal: 'SIGKILL',
            stdout: 'partial',
            error: 'node-shell killed the command at its deadline',
        });

        const requestId = submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(2000);

        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'failed',
                signal: 'SIGKILL',
                stdout: 'partial',
                error: 'node-shell killed the command at its deadline',
            },
        });
    });

    it('reports a nonzero command exit as failed and keeps its output', async () => {
        nodeShell.getExecution.mockResolvedValue({
            ...completed,
            exitCode: 7,
            stdout: 'partial',
            stderr: 'command failed',
        });

        const requestId = submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(2000);

        const state = await requests.status(requestId, 0);

        expect(state).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'failed',
                exitCode: 7,
                stdout: 'partial',
                stderr: 'command failed',
            },
        });
    });

    it('wakes waiting status calls when execution begins and when it completes', async () => {
        const requestId = submit();
        const waitingForApproval = requests.status(requestId, 25);
        const alsoWaitingForApproval = requests.status(requestId, 10);

        await vi.advanceTimersByTimeAsync(1000);
        requests.decide(requestId, 'approve');

        await expect(waitingForApproval).resolves.toMatchObject({ status: { type: 'execution' } });
        await expect(alsoWaitingForApproval).resolves.toMatchObject({ status: { type: 'execution' } });

        const waitingForCompletion = requests.status(requestId, 25);

        await vi.advanceTimersByTimeAsync(2000);

        await expect(waitingForCompletion).resolves.toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'succeeded',
            },
        });
        const timerCount = vi.getTimerCount();

        expect(timerCount).toBe(1); // Only the result retention timer remains.
    });

    it('answers a waiting status after the wait when nothing changed', async () => {
        const requestId = submit();
        const waiting = requests.status(requestId, 5);

        await vi.advanceTimersByTimeAsync(5000);

        await expect(waiting).resolves.toMatchObject({ status: { type: 'pending_approval' } });
        const timerCount = vi.getTimerCount();

        expect(timerCount).toBe(1); // Only the approval expiry timer remains.
    });

    it('forgets a final result after 1 hour', async () => {
        const requestId = submit();

        requests.decide(requestId, 'reject');
        await vi.advanceTimersByTimeAsync(60 * 60 * 1000 - 1);
        const beforeExpiry = await requests.status(requestId, 0);

        expect(beforeExpiry).toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'user_rejected',
            },
        });
        await vi.advanceTimersByTimeAsync(1);

        const afterExpiry = await requests.status(requestId, 0);

        expect(afterExpiry).toEqual({
            requestId,
            status: { type: 'not_found' },
        });
        requests.decide(requestId, 'approve');
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });
});
