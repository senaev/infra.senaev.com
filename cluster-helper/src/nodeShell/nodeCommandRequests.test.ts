import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    type ApprovalMessages, type NodeCommandRequest, NodeCommandRequests,
} from './nodeCommandRequests';
import type { NodeShellApi, NodeShellExecutionResult } from './nodeShellApi';

const NOW = new Date('2026-11-28T12:00:00.000Z');

const request: NodeCommandRequest = {
    host: 'hetzner',
    command: 'hostname',
    timeoutSeconds: 30,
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

let nodeShell: { startExecution: ReturnType<typeof vi.fn<NodeShellApi['startExecution']>>; getExecution: ReturnType<typeof vi.fn<NodeShellApi['getExecution']>> };
let messages: { post: ReturnType<typeof vi.fn<ApprovalMessages['post']>>; rewrite: ReturnType<typeof vi.fn<ApprovalMessages['rewrite']>> };
let requests: NodeCommandRequests;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    nodeShell = {
        startExecution: vi.fn<NodeShellApi['startExecution']>(() => Promise.resolve({ kind: 'started' })),
        getExecution: vi.fn<NodeShellApi['getExecution']>(() => Promise.resolve(completed)),
    };
    messages = {
        post: vi.fn<ApprovalMessages['post']>(() => Promise.resolve(42)),
        rewrite: vi.fn<ApprovalMessages['rewrite']>(() => Promise.resolve()),
    };
    requests = new NodeCommandRequests({
        nodeShell,
        messages,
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

async function submit() {
    const { requestId } = await requests.submit(request);

    return requestId;
}

describe('NodeCommandRequests', () => {
    it('posts the exact command for approval and waits, without contacting node-shell', async () => {
        const state = await requests.submit(request);

        expect(state).toMatchObject({
            host: 'hetzner',
            status: { type: 'pending_approval' },
            createdAt: NOW.toISOString(),
            expiresAt: '2026-11-28T12:10:00.000Z',
        });
        expect(messages.post).toHaveBeenCalledWith(expect.stringContaining('```\nhostname\n```'), state.requestId);
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });

    it('runs an approved command once under the request ID, and keeps its result', async () => {
        const requestId = await submit();

        expect(requests.decide(requestId, 'approve')).toBe('✅ Approved');
        expect(requests.decide(requestId, 'approve')).toBe('This request is already running');
        await vi.advanceTimersByTimeAsync(2000);

        expect(nodeShell.startExecution).toHaveBeenCalledOnce();
        expect(nodeShell.startExecution).toHaveBeenCalledWith(requestId, {
            host: 'hetzner',
            command: 'hostname',
            timeoutSeconds: 30,
        });
        await expect(requests.status(requestId, 25)).resolves.toEqual({
            requestId,
            host: 'hetzner',
            createdAt: NOW.toISOString(),
            expiresAt: '2026-11-28T12:10:00.000Z',
            status: {
                type: 'completed',
                completionReason: 'succeeded',
                exitCode: 0,
                signal: null,
                stdout: 'hetzner\n',
                stderr: '',
                outputTruncated: false,
                finishedAt: '2026-11-28T12:00:02.000Z',
            },
        });
        expect(requests.decide(requestId, 'approve')).toBe('This request has already finished (succeeded)');
        expect(messages.rewrite).toHaveBeenLastCalledWith(42, expect.stringContaining('Completed, exit code 0'));
    });

    it('returns not_found for an unknown request ID', async () => {
        await expect(requests.status('unknown', 0)).resolves.toEqual({
            requestId: 'unknown',
            status: { type: 'not_found' },
        });
    });

    it('never contacts node-shell for a rejected request', async () => {
        const requestId = await submit();

        expect(requests.decide(requestId, 'reject')).toBe('❌ Rejected');
        await vi.advanceTimersByTimeAsync(10_000);

        expect(nodeShell.startExecution).not.toHaveBeenCalled();
        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'user_rejected',
            },
        });
        expect(messages.rewrite).toHaveBeenCalledWith(42, expect.stringContaining('Rejected'));
    });

    it('expires an unapproved request after ten minutes and refuses a late approval', async () => {
        const requestId = await submit();

        await vi.advanceTimersByTimeAsync(599_999);
        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
            status: { type: 'pending_approval' },
        });
        await vi.advanceTimersByTimeAsync(1);

        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'approval_expired',
            },
        });
        expect(requests.decide(requestId, 'approve')).toBe('This request has already finished (approval expired)');
        expect(nodeShell.startExecution).not.toHaveBeenCalled();
    });

    it('does not send a command again when node-shell could not be reached', async () => {
        nodeShell.startExecution.mockRejectedValue(new Error('connect ECONNREFUSED'));

        const requestId = await submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(10_000);

        expect(nodeShell.startExecution).toHaveBeenCalledOnce();
        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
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

        const requestId = await submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(0);

        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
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

        const requestId = await submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(6000);

        expect(nodeShell.getExecution).toHaveBeenCalledTimes(3);
        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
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

        const requestId = await submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(2000);

        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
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

        const requestId = await submit();

        requests.decide(requestId, 'approve');
        await vi.advanceTimersByTimeAsync(2000);

        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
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
        const requestId = await submit();
        const waitingForApproval = requests.status(requestId, 25);

        await vi.advanceTimersByTimeAsync(1000);
        requests.decide(requestId, 'approve');

        await expect(waitingForApproval).resolves.toMatchObject({ status: { type: 'execution' } });

        const waitingForCompletion = requests.status(requestId, 25);

        await vi.advanceTimersByTimeAsync(2000);

        await expect(waitingForCompletion).resolves.toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'succeeded',
            },
        });
    });

    it('answers a waiting status after the wait when nothing changed', async () => {
        const requestId = await submit();
        const waiting = requests.status(requestId, 5);

        await vi.advanceTimersByTimeAsync(5000);

        await expect(waiting).resolves.toMatchObject({ status: { type: 'pending_approval' } });
    });

    it('forgets a final result after 1 hour', async () => {
        const requestId = await submit();

        requests.decide(requestId, 'reject');
        await vi.advanceTimersByTimeAsync(60 * 60 * 1000 - 1);
        await expect(requests.status(requestId, 0)).resolves.toMatchObject({
            status: {
                type: 'completed',
                completionReason: 'user_rejected',
            },
        });
        await vi.advanceTimersByTimeAsync(1);

        await expect(requests.status(requestId, 0)).resolves.toEqual({
            requestId,
            status: { type: 'not_found' },
        });
        expect(requests.decide(requestId, 'approve')).toBe('This request is no longer known');
    });

    it('keeps no request whose message could not be posted', async () => {
        messages.post.mockRejectedValue(new Error('Bad Request'));

        await expect(requests.submit(request)).rejects.toThrow('Bad Request');
        await vi.advanceTimersByTimeAsync(600_000);

        expect(messages.rewrite).not.toHaveBeenCalled();
    });
});
