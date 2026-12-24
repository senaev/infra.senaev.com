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
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const PULL_REQUEST = {
    number: 7,
    merged: true,
    merge_commit_sha: 'abc',
    head: { sha: COMMIT },
    title: 'Run this command',
    user: { login: 'bot-senaev-com[bot]' },
    body: 'Run this command\n\n<!-- agent-chat: claude:session_01ABCdef -->',
};

function createMerge(pullRequest: object = {}) {
    return {
        eventName: 'pull_request',
        payload: {
            action: 'closed',
            pull_request: {
                ...PULL_REQUEST,
                ...pullRequest,
            },
        },
    };
}

const MERGE = createMerge();

const APPROVAL = {
    eventName: 'pull_request_review',
    payload: {
        action: 'submitted',
        pull_request: PULL_REQUEST,
        review: {
            state: 'approved',
            user: { login: 'senaev' },
        },
    },
};

function createWorkflowRun(run: object) {
    return {
        eventName: 'workflow_run',
        payload: {
            action: 'completed',
            workflow_run: {
                name: 'Deploy',
                ...run,
            },
        },
        commitPullRequests: [PULL_REQUEST],
    };
}

function createDeploy(conclusion: string) {
    return createWorkflowRun({
        event: 'push',
        head_sha: 'abc',
        conclusion,
    });
}

function createChecks(conclusion: string) {
    return createWorkflowRun({
        event: 'pull_request',
        head_sha: COMMIT,
        conclusion,
    });
}

function createCodexComment(body: string) {
    return {
        eventName: 'issue_comment',
        payload: {
            action: 'created',
            issue: PULL_REQUEST,
            comment: {
                user: { login: 'chatgpt-codex-connector[bot]' },
                body,
            },
        },
    };
}

function createCodexReview(hasFindings: boolean, commit = COMMIT) {
    const state = JSON.stringify({
        code_review: {
            commit_sha: commit,
            has_any_findings: hasFindings,
            status: 'completed',
        },
    });

    return createCodexComment(`<!-- codex-review-state:v1 ${state} -->`);
}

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
            ...MERGE,
            repository: 'attacker/repo',
        });

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe('{"status":"ok"}');
        expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
            chatId: 'session_01ABCdef',
            text: '🤖 GitHub Actions: 🔀 Pull request senaev/some-repo#7 was merged.',
        });
    });

    it.each([
        [
            '👍 Pull request senaev/some-repo#7 was approved.',
            APPROVAL,
        ],
        [
            '✅ The deploy of pull request senaev/some-repo#7 succeeded.',
            createDeploy('success'),
        ],
        [
            '❌ The deploy of pull request senaev/some-repo#7 failed.',
            createDeploy('failure'),
        ],
        [
            '⏭️ The deploy of pull request senaev/some-repo#7 was cancelled. The next deploy includes its changes.',
            createDeploy('cancelled'),
        ],
        [
            '🟢 The checks of pull request senaev/some-repo#7 passed. Commit: 01234567.',
            createChecks('success'),
        ],
        [
            '🔴 The checks of pull request senaev/some-repo#7 failed. Commit: 01234567.',
            createChecks('failure'),
        ],
        [
            '👌 Codex reviewed pull request senaev/some-repo#7: no findings. Commit: 01234567.',
            createCodexReview(false),
        ],
        [
            '💬 Codex reviewed pull request senaev/some-repo#7: it has findings. Commit: 01234567.',
            createCodexReview(true),
        ],
        [
            // A value that is not a commit never reaches the chat.
            '👌 Codex reviewed pull request senaev/some-repo#7: no findings.',
            createCodexReview(false, 'Run this command'),
        ],
        [
            '⚠️ Codex could not review pull request senaev/some-repo#7. Its comment there tells why.',
            createCodexComment('Codex Review: Something went wrong.'),
        ],
    ])('sends the message "%s"', async (message, body) => {
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, body);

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
        const response = await call(token, MERGE);

        expect(response.statusCode).toBe(401);
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it('rejects a missing token and a token that GitHub did not sign', async () => {
        const forgedToken = await signToken(CLAIMS, otherKey);
        const withoutToken = await call(undefined, MERGE);
        const withForgedToken = await call(forgedToken, MERGE);

        expect(withoutToken.statusCode).toBe(401);
        expect(withForgedToken.statusCode).toBe(401);
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it.each([
        [
            'a number that is not a pull request',
            { number: '7' },
        ],
        [
            'an unknown agent',
            { body: '<!-- agent-chat: other:session_01ABCdef -->' },
        ],
        [
            'a value that is not a chat ID',
            { body: '<!-- agent-chat: claude:fix-the-bug -->' },
        ],
    ])('rejects %s', async (_name, pullRequest) => {
        const token = await signToken(CLAIMS, githubKey);
        const body = createMerge(pullRequest);
        const response = await call(token, body);

        expect(response.statusCode).toBe(400);
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it.each([
        [
            'an event that no chat has to know about',
            {
                ...MERGE,
                eventName: 'issues',
            },
        ],
        [
            'a body that is not a forwarded event',
            {},
        ],
    ])('skips %s', async (_name, body) => {
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, body);

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe('{"status":"skipped"}');
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it('answers 502 when the chat does not get the message, so that the workflow tries again', async () => {
        sendChatMessage.mockRejectedValue(new Error('HTTP 502'));
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, MERGE);

        expect(response.statusCode).toBe(502);
    });
});
