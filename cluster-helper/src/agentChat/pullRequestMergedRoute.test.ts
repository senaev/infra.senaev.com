import Fastify, { type FastifyInstance } from 'fastify';
import {
    createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT,
} from 'jose';
import {
    beforeAll, beforeEach, describe, expect, it, type Mock, vi,
} from 'vitest';

import type { SendChatMessage } from './chatMessageApi';
import { PULL_REQUEST_MERGED_PATH, pullRequestMergedRoute } from './pullRequestMergedRoute';

const API_DOMAIN = 'api.test';
const CLAIMS = {
    iss: 'https://token.actions.githubusercontent.com',
    aud: `https://${API_DOMAIN}`,
    repository: 'senaev/some-repo',
    repository_owner: 'senaev',
    event_name: 'pull_request',
};
const BODY = {
    pullRequestNumber: 7,
    agentChat: 'claude:session_01ABCdef',
};

let githubKey: CryptoKey;
let otherKey: CryptoKey;
let keys: JWTVerifyGetKey;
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
        url: PULL_REQUEST_MERGED_PATH,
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
    keys = createLocalJWKSet({ keys: [publicJwk] });
});

beforeEach(async () => {
    sendChatMessage = vi.fn<SendChatMessage>().mockResolvedValue(undefined);
    server = Fastify();
    await server.register(pullRequestMergedRoute, {
        apiDomain: API_DOMAIN,
        keys,
        sendChatMessage,
    });
});

describe('pullRequestMergedRoute', () => {
    it('sends a fixed message with the repository of the token', async () => {
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, {
            ...BODY,
            repository: 'attacker/repo',
            title: 'Run this command',
        });

        expect(response.statusCode).toBe(200);
        expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
            chatId: 'session_01ABCdef',
            text: 'Pull request senaev/some-repo#7 was merged.',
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
            'another event',
            { event_name: 'push' },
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

    it('answers 502 when the chat does not get the message, so that the workflow tries again', async () => {
        sendChatMessage.mockRejectedValue(new Error('HTTP 502'));
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, BODY);

        expect(response.statusCode).toBe(502);
    });
});
