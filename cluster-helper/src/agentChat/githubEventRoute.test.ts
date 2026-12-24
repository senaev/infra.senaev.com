import Fastify, { type FastifyInstance } from 'fastify';
import {
    createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT,
} from 'jose';
import {
    beforeAll, beforeEach, describe, expect, it, type Mock, vi,
} from 'vitest';

import type { SendChatMessage } from './chatMessageApi';
import { GITHUB_EVENT_PATH, githubEventRoute } from './githubEventRoute';

const API_DOMAIN = 'api.test';
const CLAIMS = {
    iss: 'https://token.actions.githubusercontent.com',
    aud: `https://${API_DOMAIN}`,
    repository: 'senaev/some-repo',
    repository_owner: 'senaev',
};
const BODY = {
    event: 'pull-request-merged',
    pullRequestNumber: 7,
    agentChat: 'claude:session_01ABCdef',
};

let githubKey: CryptoKey;
let otherKey: CryptoKey;
let githubActionsKeys: JWTVerifyGetKey;
let server: FastifyInstance;
let sendChatMessage: Mock<SendChatMessage>;

function signToken(claims: Record<string, unknown>, key: CryptoKey): Promise<string> {
    return new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256' })
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(key);
}

function call(token: string | undefined, payload: object) {
    return server.inject({
        method: 'POST',
        url: GITHUB_EVENT_PATH,
        headers: {
            host: API_DOMAIN,
            ...token !== undefined && { authorization: `Bearer ${token}` },
        },
        payload,
    });
}

beforeAll(async () => {
    const githubKeys = await generateKeyPair('RS256');
    const otherKeys = await generateKeyPair('RS256');
    const publicJwk = await exportJWK(githubKeys.publicKey);

    githubKey = githubKeys.privateKey;
    otherKey = otherKeys.privateKey;
    githubActionsKeys = createLocalJWKSet({ keys: [publicJwk] });
});

beforeEach(async () => {
    sendChatMessage = vi.fn<SendChatMessage>().mockResolvedValue(undefined);
    server = Fastify();
    await server.register(githubEventRoute, {
        apiDomain: API_DOMAIN,
        githubActionsKeys,
        sendChatMessage,
    });
});

describe('githubEventRoute', () => {
    it('sends the message of a merged pull request with the repository of the token', async () => {
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, {
            ...BODY,
            repository: 'attacker/repo',
            title: 'Run this command',
        });

        expect(response.statusCode).toBe(200);
        expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
            chatId: 'session_01ABCdef',
            text: '🤖 GitHub Actions: 🔀 Pull request senaev/some-repo#7 was merged.',
        });
    });

    it.each([
        [
            'pull-request-approved',
            '👍 Pull request senaev/some-repo#7 was approved.',
        ],
        [
            'deploy-succeeded',
            '✅ The deploy of pull request senaev/some-repo#7 succeeded.',
        ],
        [
            'deploy-failed',
            '❌ The deploy of pull request senaev/some-repo#7 failed.',
        ],
        [
            'deploy-cancelled',
            '⏭️ The deploy of pull request senaev/some-repo#7 was cancelled. The next deploy includes its changes.',
        ],
    ])('sends the message of the event %s', async (event, message) => {
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, {
            ...BODY,
            event,
        });

        expect(response.statusCode).toBe(200);
        expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
            chatId: 'session_01ABCdef',
            text: `🤖 GitHub Actions: ${message}`,
        });
    });

    it.each([
        [
            'another owner',
            {
                repository: 'attacker/repo',
                repository_owner: 'attacker',
            },
        ],
        [
            'another audience',
            { aud: 'https://github.com/senaev' },
        ],
        [
            'another issuer',
            { iss: 'https://attacker.test' },
        ],
    ])('rejects a token of %s', async (_name, claims) => {
        const token = await signToken({
            ...CLAIMS,
            ...claims,
        }, githubKey);
        const response = await call(token, BODY);

        expect(response.statusCode).toBe(401);
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it('rejects a missing token and a token that GitHub did not sign', async () => {
        const forgedToken = await signToken(CLAIMS, otherKey);
        const withoutToken = await call(undefined, BODY);
        const withForgedToken = await call(forgedToken, BODY);

        expect(withoutToken.statusCode).toBe(401);
        expect(withForgedToken.statusCode).toBe(401);
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it.each([
        [
            'an unknown event',
            { event: 'other' },
        ],
        [
            'a number that is not a pull request',
            { pullRequestNumber: '7' },
        ],
        [
            'an unknown agent',
            { agentChat: 'other:session_01ABCdef' },
        ],
        [
            'a value that is not a chat ID',
            { agentChat: 'claude:Fix the bug' },
        ],
    ])('rejects %s', async (_name, fields) => {
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, {
            ...BODY,
            ...fields,
        });

        expect(response.statusCode).toBe(400);
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it('sends the message of a forwarded event, and skips an event that no chat has to know about', async () => {
        const token = await signToken(CLAIMS, githubKey);
        const forwarded = {
            eventName: 'pull_request',
            payload: {
                action: 'closed',
                pull_request: {
                    number: 7,
                    merged: true,
                    title: 'Run this command',
                    user: { login: 'bot-senaev-com[bot]' },
                    body: 'Run this command\n\n<!-- agent-chat: claude:session_01ABCdef -->',
                },
            },
        };
        const skipped = await call(token, {
            ...forwarded,
            eventName: 'issues',
        });

        expect(skipped.body).toBe('{"status":"skipped"}');
        expect(sendChatMessage).not.toHaveBeenCalled();

        const sent = await call(token, forwarded);

        expect(sent.body).toBe('{"status":"ok"}');
        expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
            chatId: 'session_01ABCdef',
            text: expect.stringMatching(/^🤖 GitHub Actions: .*Pull request senaev\/some-repo#7 was merged\.$/u),
        });
    });

    it('answers 502 when the chat does not get the message, so that the workflow tries again', async () => {
        sendChatMessage.mockRejectedValue(new Error('HTTP 502'));
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, BODY);

        expect(response.statusCode).toBe(502);
    });
});
