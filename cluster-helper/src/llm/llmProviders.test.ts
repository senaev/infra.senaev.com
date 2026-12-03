import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    describe, expect, it, vi,
} from 'vitest';

import { createLlmProviderFallbackOrder } from './llmProviders';

vi.mock('../env', () => {
    return {
        LLM_SERVER_URL: 'http://llm-server:8080',
        OPENROUTER_API_KEY: 'key',
        API_DOMAIN: 'example.com',
    };
});

function parseBody(init: RequestInit | undefined): unknown {
    const text = String(init?.body);

    return JSON.parse(text);
}

function createClient(): MtlsClient {
    return {
        fetch: vi.fn<MtlsClient['fetch']>(() => {
            const response = Response.json({
                status: 'ok',
                result: '{"items":[]}',
            });

            return Promise.resolve(response);
        }),
        close: () => Promise.resolve(),
    };
}

describe('createLlmProviderFallbackOrder', () => {
    it('asks Codex, then Claude Code, then OpenRouter, and not the disabled llm-server', () => {
        const providers = createLlmProviderFallbackOrder({
            codexClient: createClient(),
            claudeCodeClient: createClient(),
        });
        const names = providers.map(({ name }) => name);

        expect(names).toEqual([
            'codex',
            'claude-code',
            'openrouter',
        ]);
    });

    it('sends each code agent its fast and cheap model', async () => {
        const codexClient = createClient();
        const claudeCodeClient = createClient();
        const [
            codex,
            claudeCode,
        ] = createLlmProviderFallbackOrder({
            codexClient,
            claudeCodeClient,
        });
        const request = {
            messages: [],
            jsonSchema: {
                name: 'answer',
                schema: {},
            },
        };

        await codex?.requestJson(request);
        await claudeCode?.requestJson(request);

        const codexInit = vi.mocked(codexClient.fetch).mock.calls[0]?.[1];
        const claudeInit = vi.mocked(claudeCodeClient.fetch).mock.calls[0]?.[1];
        const codexBody: unknown = parseBody(codexInit);
        const claudeBody: unknown = parseBody(claudeInit);

        expect(codexBody).toMatchObject({
            model: 'gpt-6-luna',
            reasoningEffort: 'low',
        });
        expect(claudeBody).toMatchObject({ model: 'haiku' });
        expect(claudeBody).not.toHaveProperty('reasoningEffort');
    });
});
