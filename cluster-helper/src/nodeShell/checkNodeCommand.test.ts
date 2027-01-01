import {
    describe, expect, it, vi,
} from 'vitest';

import type { LlmProvider } from '../llm/llmProviders';

import { checkNodeCommand } from './checkNodeCommand';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            error: vi.fn(),
        },
    };
});

const request = {
    host: 'hetzner',
    command: 'rm -rf /tmp/x',
    context: 'Clean up.',
    actionDescription: 'Reads the folder.',
    expectedOutcome: 'A list of files.',
};

function provider(name: string, answer: unknown): LlmProvider {
    return {
        name,
        requestJson: vi.fn(() => {
            if (answer instanceof Error) {
                return Promise.reject(answer);
            }

            const json = JSON.stringify(answer);

            return Promise.resolve(json);
        }),
    };
}

describe('checkNodeCommand', () => {
    it('sends the command and its explanation without tools and returns the verdict', async () => {
        const codex = provider('Codex', {
            verdict: 'does_not_match',
            reason: 'It deletes the folder.',
        });

        const check = await checkNodeCommand({
            providers: [codex],
            request,
        });

        expect(check).toEqual({
            verdict: 'does_not_match',
            reason: 'It deletes the folder.',
        });
        const expectedRequest = expect.objectContaining({
            toolsEnabled: false,
            messages: [
                expect.objectContaining({ role: 'system' }),
                {
                    role: 'user',
                    content: expect.stringContaining('"command":"rm -rf /tmp/x"'),
                },
            ],
        });

        expect(codex.requestJson).toHaveBeenCalledWith(expectedRequest);
    });

    it('drops the reason of a match', async () => {
        const check = await checkNodeCommand({
            providers: [
                provider('Codex', {
                    verdict: 'matches',
                    reason: '',
                }),
            ],
            request,
        });

        expect(check).toEqual({ verdict: 'matches' });
    });

    it('asks the next provider when an answer has no reason for a problem', async () => {
        const claudeCode = provider('Claude Code', {
            verdict: 'partly_matches',
            reason: 'It also deletes.',
        });

        const check = await checkNodeCommand({
            providers: [
                provider('Codex', {
                    verdict: 'partly_matches',
                    reason: ' ',
                }),
                claudeCode,
            ],
            request,
        });

        expect(check).toEqual({
            verdict: 'partly_matches',
            reason: 'It also deletes.',
        });
    });

    it('is not_checked when no provider answers', async () => {
        const check = await checkNodeCommand({
            providers: [
                provider('Codex', new Error('409 busy')),
                provider('Claude Code', { verdict: 'maybe' }),
            ],
            request,
        });

        expect(check).toEqual({
            verdict: 'not_checked',
            reason: 'Codex and Claude Code gave no usable answer.',
        });
    });
});
