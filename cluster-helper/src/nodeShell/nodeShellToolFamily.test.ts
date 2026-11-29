import {
    describe, expect, it, vi,
} from 'vitest';

import type { NodeCommandRequests, NodeCommandState } from './nodeCommandRequests';
import { createNodeShellToolFamily } from './nodeShellToolFamily';

const state: NodeCommandState = {
    requestId: 'r1',
    host: 'hetzner',
    status: 'pending_approval',
    createdAt: '2026-11-28T12:00:00.000Z',
    expiresAt: '2026-11-28T12:10:00.000Z',
};

const args = {
    host: 'hetzner',
    command: 'hostname',
    timeoutSeconds: 30,
    context: 'Check the node.',
    actionDescription: 'Prints the host name.',
    expectedOutcome: 'hetzner',
};

function createFamily() {
    const requests = {
        submit: vi.fn<NodeCommandRequests['submit']>(() => Promise.resolve(state)),
        status: vi.fn<NodeCommandRequests['status']>(() => Promise.resolve(state)),
    };

    return {
        requests,
        family: createNodeShellToolFamily({
            requests,
            clientId: 'client',
        }),
    };
}

describe('node-shell tools', () => {
    it('submits for the calling client, with the longest approval time by default', async () => {
        const { requests, family } = createFamily();

        await expect(family.call('submit', args)).resolves.toEqual({
            isError: false,
            body: {
                status: 'ok',
                request: state,
            },
        });
        expect(requests.submit).toHaveBeenCalledWith('client', {
            ...args,
            approvalTtlSeconds: 600,
        });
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
            '"command" must be a string of 1-16384 bytes',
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
                approvalTtlSeconds: 601,
            },
            '"approvalTtlSeconds" must be an integer from 1 to 600',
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

    it('does not limit the length of the explanations', async () => {
        const { requests, family } = createFamily();

        await family.call('submit', {
            ...args,
            context: 'x'.repeat(1000),
        });

        expect(requests.submit).toHaveBeenCalledWith('client', expect.objectContaining({ context: 'x'.repeat(1000) }));
    });

    it('reads the status of the calling client, and answers not_found for an unknown request', async () => {
        const { requests, family } = createFamily();

        requests.status.mockResolvedValueOnce({
            requestId: 'r1',
            status: 'not_found',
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
                    status: 'not_found',
                },
            },
        });
        expect(requests.status).toHaveBeenCalledWith('client', 'r1', 25);
        await expect(family.call('status', {
            requestId: 'r1',
            waitSeconds: 26,
        })).resolves.toMatchObject({ isError: true });
    });
});
