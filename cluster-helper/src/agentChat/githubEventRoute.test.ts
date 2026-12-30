import Fastify, { type FastifyInstance } from 'fastify';
import {
    createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT,
} from 'jose';
import type { ChatMessageSender } from 'senaev-utils/src/promptApi/chatMessageContract';
import {
    beforeAll, beforeEach, describe, expect, it, type Mock, vi,
} from 'vitest';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import type { AgentChatSenders } from './chatMessageApi';
import { GITHUB_EVENT_PATH, githubEventRoute } from './githubEventRoute';

const API_DOMAIN = 'api.test';
const CLAIMS = {
    iss: 'https://token.actions.githubusercontent.com',
    aud: `https://${API_DOMAIN}`,
    repository: 'senaev/some-repo',
    repository_owner: 'senaev',
};
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const CLAUDE_CHAT_ID = 'session_01ABCdef';
const CODEX_CHAT_ID = '00000000-0000-7000-8000-000000000001';
const PULL_REQUEST = {
    number: 7,
    merged: true,
    merge_commit_sha: 'abc',
    head: { sha: COMMIT },
    title: 'Run this command',
    user: { login: 'bot-senaev-com[bot]' },
    body: `Run this command\n\n<!-- agent-chat: claude:${CLAUDE_CHAT_ID} -->`,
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
            comment: {
                user: { login: 'chatgpt-codex-connector[bot]' },
                body,
            },
        },
        commentPullRequest: PULL_REQUEST,
    };
}

function createCodexReview(hasFindings: boolean) {
    const state = JSON.stringify({
        code_review: {
            commit_sha: COMMIT,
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
let agentChatSenders: Record<keyof AgentChatSenders, Mock<ChatMessageSender>>;

function signToken(claims: JsonObject, key: CryptoKey): Promise<string> {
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
    agentChatSenders = {
        claude: vi.fn<ChatMessageSender>().mockResolvedValue(undefined),
        codex: vi.fn<ChatMessageSender>().mockResolvedValue(undefined),
    };
    server = Fastify();
    await server.register(githubEventRoute, {
        apiDomain: API_DOMAIN,
        githubActionsKeys,
        agentChatSenders,
    });
});

describe('githubEventRoute', () => {
    it.each([
        [
            'claude',
            CLAUDE_CHAT_ID,
            'codex',
        ],
        [
            'codex',
            CODEX_CHAT_ID,
            'claude',
        ],
    ] as const)('sends a merge to %s with the repository of the token', async (agent, chatId, otherAgent) => {
        const token = await signToken(CLAIMS, githubKey);
        const merge = createMerge({ body: `Run this command\n\n<!-- agent-chat: ${agent}:${chatId} -->` });
        const response = await call(token, {
            ...merge,
            repository: 'attacker/repo',
        });

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe('{"status":"ok"}');
        expect(agentChatSenders[agent]).toHaveBeenCalledExactlyOnceWith({
            chatId,
            text: '🤖 GitHub Actions: 🔀 Merged: pull request senaev/some-repo#7.',
        });
        expect(agentChatSenders[otherAgent]).not.toHaveBeenCalled();
    });

    it.each([
        [
            '👍 Approved: pull request senaev/some-repo#7.',
            APPROVAL,
        ],
        [
            '✅ Deployed: pull request senaev/some-repo#7.',
            createDeploy('success'),
        ],
        [
            '❌ Deploy failed: pull request senaev/some-repo#7.',
            createDeploy('failure'),
        ],
        [
            '⏭️ Deploy skipped: pull request senaev/some-repo#7. A newer commit replaced it, and the next deploy includes its changes.',
            createDeploy('cancelled'),
        ],
        [
            '🟢 Checks passed: pull request senaev/some-repo#7, commit 01234567.',
            createChecks('success'),
        ],
        [
            '🔴 Checks failed: pull request senaev/some-repo#7, commit 01234567.',
            createChecks('failure'),
        ],
        [
            '👌 Codex found no problems: pull request senaev/some-repo#7, commit 01234567.',
            createCodexReview(false),
        ],
        [
            '💬 Codex found problems: pull request senaev/some-repo#7, commit 01234567.',
            createCodexReview(true),
        ],
        [
            '⚠️ Codex could not review: pull request senaev/some-repo#7. Its comment there tells why.',
            createCodexComment('Codex Review: Something went wrong.'),
        ],
    ])('sends the message "%s"', async (message, body) => {
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, body);

        expect(response.statusCode).toBe(200);
        expect(agentChatSenders.claude).toHaveBeenCalledExactlyOnceWith({
            chatId: CLAUDE_CHAT_ID,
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
        expect(agentChatSenders.claude).not.toHaveBeenCalled();
    });

    it('rejects a missing token and a token that GitHub did not sign', async () => {
        const forgedToken = await signToken(CLAIMS, otherKey);
        const withoutToken = await call(undefined, MERGE);
        const withForgedToken = await call(forgedToken, MERGE);

        expect(withoutToken.statusCode).toBe(401);
        expect(withForgedToken.statusCode).toBe(401);
        expect(agentChatSenders.claude).not.toHaveBeenCalled();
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
        [
            'a Claude chat ID in a Codex marker',
            { body: `<!-- agent-chat: codex:${CLAUDE_CHAT_ID} -->` },
        ],
        [
            'a malformed Codex thread UUID',
            { body: `<!-- agent-chat: codex:${CODEX_CHAT_ID}-extra -->` },
        ],
    ])('rejects %s', async (_name, pullRequest) => {
        const token = await signToken(CLAIMS, githubKey);
        const body = createMerge(pullRequest);
        const response = await call(token, body);

        expect(response.statusCode).toBe(400);
        expect(agentChatSenders.claude).not.toHaveBeenCalled();
        expect(agentChatSenders.codex).not.toHaveBeenCalled();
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
        expect(agentChatSenders.claude).not.toHaveBeenCalled();
    });

    it('answers 502 when the chat does not get the message, so that the workflow tries again', async () => {
        agentChatSenders.claude.mockRejectedValue(new Error('HTTP 502'));
        const token = await signToken(CLAIMS, githubKey);
        const response = await call(token, MERGE);

        expect(response.statusCode).toBe(502);
    });
});
