import {
    describe, expect, it,
} from 'vitest';

import { parseAuthority } from './proxy';
import {
    createApiKeyRules, createGitHubRules, type HeaderRules, mergeRules,
} from './rules';

describe('createApiKeyRules', () => {
    it('sets a Bearer key for each host', async () => {
        const rules = createApiKeyRules('{"openrouter.ai": "OPENROUTER_API_KEY", "api.groq.com": "GROQ_API_KEY"}', {
            OPENROUTER_API_KEY: 'or-secret',
            GROQ_API_KEY: 'groq-secret',
        });

        const openrouter = await rules.get('openrouter.ai')?.authorization?.();
        const groq = await rules.get('api.groq.com')?.authorization?.();

        expect(openrouter).toBe('Bearer or-secret');
        expect(groq).toBe('Bearer groq-secret');
    });

    it('allows no keys', () => {
        const rules = createApiKeyRules('{}', {});

        expect(rules.size).toBe(0);
    });

    it('fails without the variable, and does not show other values', () => {
        const create = () => createApiKeyRules('{"openrouter.ai": "OPENROUTER_API_KEY"}', { OTHER: 'secret' });

        expect(create).toThrow('openrouter.ai needs the environment variable OPENROUTER_API_KEY');
        expect(create).not.toThrow(/secret/);
    });

    it('fails on a key that is not a valid header value, and does not show it', () => {
        const create = () => createApiKeyRules('{"openrouter.ai": "OPENROUTER_API_KEY"}', { OPENROUTER_API_KEY: 'secret\n' });

        expect(create).toThrow('LLM_SECRETS_API_KEYS: openrouter.ai makes an invalid header value');
        expect(create).not.toThrow(/secret/);
    });

    it.each([
        [
            'an array',
            '[]',
        ],
        [
            'an upper-case host',
            '{"OpenRouter.ai": "KEY"}',
        ],
        [
            'a host with a port',
            '{"openrouter.ai:443": "KEY"}',
        ],
        [
            'a variable that is not a string',
            '{"openrouter.ai": 1}',
        ],
        [
            'a variable with a template',
            '{"openrouter.ai": "${KEY}"}',
        ],
    ])('rejects %s', (_case, json) => {
        expect(() => createApiKeyRules(json, { KEY: 'x' })).toThrow('LLM_SECRETS_API_KEYS');
    });
});

describe('createGitHubRules', () => {
    it('authenticates git, the API and uploads with the current app token', async () => {
        const tokens = [
            'ghs_first',
            'ghs_second',
            'ghs_third',
        ];
        const rules = createGitHubRules(() => Promise.resolve(tokens.shift() ?? ''));

        const git = await rules.get('github.com')?.authorization?.();
        const api = await rules.get('api.github.com')?.authorization?.();
        const uploads = await rules.get('uploads.github.com')?.authorization?.();
        const credentials = Buffer.from(git?.replace('Basic ', '') ?? '', 'base64').toString();

        expect(credentials).toBe('x-access-token:ghs_first');
        expect(api).toBe('token ghs_second');
        expect(uploads).toBe('token ghs_third');
    });

    it('rejects an invalid token, and does not show it', async () => {
        const rules = createGitHubRules(() => Promise.resolve('secret\n'));
        const result = rules.get('api.github.com')?.authorization?.();

        await expect(result).rejects.toThrow('GitHub App token makes an invalid header value');
        await expect(result).rejects.not.toThrow(/secret/);
    });
});

describe('mergeRules', () => {
    const rule = { authorization: () => Promise.resolve('x') };

    it('joins the groups', () => {
        const first: HeaderRules = new Map([
            [
                'a.test',
                rule,
            ],
        ]);
        const second: HeaderRules = new Map([
            [
                'b.test',
                rule,
            ],
        ]);

        const rules = mergeRules(first, second);

        expect([...rules.keys()]).toEqual([
            'a.test',
            'b.test',
        ]);
    });

    it('refuses two rules for one host', () => {
        const group: HeaderRules = new Map([
            [
                'a.test',
                rule,
            ],
        ]);

        expect(() => mergeRules(group, group)).toThrow('Two rules for a.test');
    });

    it('refuses no rules at all', () => {
        expect(() => mergeRules(new Map())).toThrow('No rules');
    });
});

describe('parseAuthority', () => {
    it.each([
        [
            'api.github.com:443',
            {
                host: 'api.github.com',
                port: 443,
            },
        ],
        [
            'API.GitHub.com:443',
            {
                host: 'api.github.com',
                port: 443,
            },
        ],
        [
            '[::1]:8443',
            {
                host: '::1',
                port: 8443,
            },
        ],
    ])('reads %s', (authority, expected) => {
        const parsed = parseAuthority(authority);

        expect(parsed).toEqual(expected);
    });

    it.each([
        'api.github.com',
        'api.github.com:0',
        'api.github.com:70000',
        'user@api.github.com:443',
        '/path',
    ])(
        'rejects %s',
        (authority) => {
            const parsed = parseAuthority(authority);

            expect(parsed).toBeUndefined();
        }
    );
});
