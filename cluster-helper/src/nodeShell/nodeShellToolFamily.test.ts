import {
    describe, expect, it, vi,
} from 'vitest';

import {
    ApprovalMessageTooLongError, type NodeCommandRequests, type NodeCommandState,
} from './nodeCommandRequests';
import { createNodeShellToolFamily } from './nodeShellToolFamily';

const state: NodeCommandState = {
    requestId: 'r1',
    host: 'hetzner',
    status: { type: 'pending_approval' },
    createdAt: '2026-11-28T12:00:00.000Z',
    expiresAt: '2026-11-28T12:10:00.000Z',
};

const args = {
    host: 'hetzner',
    command: 'hostname\nuname',
    timeoutSeconds: 30,
    context: 'Check the node.',
    actionDescription: 'Prints the host name.',
    expectedOutcome: 'hetzner',
};

function createFamily() {
    const requests = {
        submit: vi.fn<NodeCommandRequests['submit']>(() => state),
        status: vi.fn<NodeCommandRequests['status']>(() => Promise.resolve(state)),
        stop: vi.fn<NodeCommandRequests['stop']>().mockResolvedValue('stopped'),
    };

    return {
        requests,
        family: createNodeShellToolFamily({ requests }),
    };
}

describe('node-shell tools', () => {
    it('submits the command request', async () => {
        const { requests, family } = createFamily();

        await expect(family.call('submit', args)).resolves.toEqual({
            isError: false,
            body: {
                status: 'ok',
                request: state,
            },
        });
        expect(requests.submit).toHaveBeenCalledWith(args);
        expect(family.definitions.submit?.inputSchema.properties).not.toHaveProperty('approvalTtlSeconds');
    });

    it.each([
        [
            {
                ...args,
                user: 'root',
            },
            'Unknown argument "user"',
        ],
        [
            {
                ...args,
                command: '',
            },
            '"command" must be a string of 1-16384 bytes without NUL bytes',
        ],
        [
            {
                ...args,
                command: 'hostname\0',
            },
            '"command" must be a string of 1-16384 bytes without NUL bytes',
        ],
        [
            {
                ...args,
                timeoutSeconds: 3601,
            },
            '"timeoutSeconds" must be an integer from 1 to 3600',
        ],
        [
            {
                ...args,
                approvalTtlSeconds: 60,
            },
            'Unknown argument "approvalTtlSeconds"',
        ],
        [
            {
                ...args,
                context: '',
            },
            '"context", "actionDescription" and "expectedOutcome" must be non-empty strings',
        ],
    ])('refuses invalid arguments without asking anyone: %j', async (invalid, message) => {
        const { requests, family } = createFamily();

        await expect(family.call('submit', invalid)).resolves.toEqual({
            isError: true,
            body: {
                status: 'error',
                message,
            },
        });
        expect(requests.submit).not.toHaveBeenCalled();
    });

    it('accepts an explanation longer than the suggested length', async () => {
        const { requests, family } = createFamily();

        await family.call('submit', {
            ...args,
            context: 'x'.repeat(1000),
        });

        expect(requests.submit).toHaveBeenCalledWith(expect.objectContaining({ context: 'x'.repeat(1000) }));
    });

    it('returns an input error if the complete approval message does not fit in Telegram', async () => {
        const { requests, family } = createFamily();

        requests.submit.mockImplementationOnce(() => {
            throw new ApprovalMessageTooLongError('The approval message is too long for Telegram.');
        });

        await expect(family.call('submit', args)).resolves.toMatchObject({
            isError: true,
            body: {
                status: 'error',
                message: 'The approval message is too long for Telegram.',
            },
        });
    });

    it('looks up status by request ID and returns not_found for an unknown request', async () => {
        const { requests, family } = createFamily();

        requests.status.mockResolvedValueOnce({
            requestId: 'r1',
            status: { type: 'not_found' },
        });

        await expect(family.call('status', {
            requestId: 'r1',
            waitSeconds: 25,
        })).resolves.toEqual({
            isError: false,
            body: {
                status: 'ok',
                request: {
                    requestId: 'r1',
                    status: { type: 'not_found' },
                },
            },
        });
        expect(requests.status).toHaveBeenCalledWith('r1', 25);
        await expect(family.call('status', {
            requestId: 'r1',
            waitSeconds: 26,
        })).resolves.toMatchObject({ isError: true });
    });

    it('stops an execution by request ID and reports the outcome', async () => {
        const { requests, family } = createFamily();

        await expect(family.call('stop', { requestId: 'r1' })).resolves.toEqual({
            isError: false,
            body: {
                status: 'ok',
                requestId: 'r1',
                outcome: 'stopped',
            },
        });
        expect(requests.stop).toHaveBeenCalledWith('r1');
    });

    it.each([
        { requestId: 'r/1' },
        { requestId: 1 },
        {
            requestId: 'r1',
            waitSeconds: 0,
        },
    ])('rejects invalid stop arguments: %j', async (invalid) => {
        const { requests, family } = createFamily();

        await expect(family.call('stop', invalid)).resolves.toMatchObject({ isError: true });
        expect(requests.stop).not.toHaveBeenCalled();
    });
});
