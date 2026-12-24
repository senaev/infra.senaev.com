import {
    describe, expect, it,
} from 'vitest';

import { readForwardedEvent } from './readForwardedEvent';

const PULL_REQUEST = {
    number: 7,
    merged: true,
    merge_commit_sha: 'abc',
    head: { sha: 'def' },
    user: { login: 'bot-senaev-com[bot]' },
    body: 'Some text\n\n<!-- agent-chat: claude:session_01ABCdef -->',
};

function createMerge(pullRequest: object = {}, action = 'closed') {
    return {
        eventName: 'pull_request',
        payload: {
            action,
            pull_request: {
                ...PULL_REQUEST,
                ...pullRequest,
            },
        },
    };
}

function createReview(review: object = {}) {
    return {
        eventName: 'pull_request_review',
        payload: {
            action: 'submitted',
            pull_request: PULL_REQUEST,
            review: {
                state: 'approved',
                user: { login: 'senaev' },
                ...review,
            },
        },
    };
}

function createDeploy(run: object = {}, commitPullRequests: unknown = [PULL_REQUEST]) {
    return {
        eventName: 'workflow_run',
        payload: {
            action: 'completed',
            workflow_run: {
                name: 'Deploy',
                event: 'push',
                head_sha: 'abc',
                conclusion: 'success',
                ...run,
            },
        },
        commitPullRequests,
    };
}

function createChecks(run: object = {}) {
    return createDeploy({
        event: 'pull_request',
        head_sha: 'def',
        ...run,
    });
}

function createComment(comment: object = {}) {
    return {
        eventName: 'issue_comment',
        payload: {
            action: 'created',
            comment: {
                user: { login: 'chatgpt-codex-connector[bot]' },
                body: 'Codex Review: Something went wrong.',
                ...comment,
            },
        },
        commentPullRequest: PULL_REQUEST,
    };
}

function createCodexReview(commit: string) {
    const state = JSON.stringify({
        code_review: {
            commit_sha: commit,
            has_any_findings: false,
            status: 'completed',
        },
    });

    return createComment({ body: `<!-- codex-review-state:v1 ${state} -->` });
}

describe('readForwardedEvent', () => {
    it.each([
        [
            'pull-request-merged',
            createMerge(),
        ],
        [
            'pull-request-approved',
            createReview(),
        ],
        [
            'deploy-succeeded',
            createDeploy(),
        ],
        [
            'deploy-cancelled',
            createDeploy({ conclusion: 'cancelled' }),
        ],
        [
            'deploy-failed',
            createDeploy({ conclusion: 'failure' }),
        ],
        [
            'deploy-failed',
            createDeploy({ conclusion: 'timed_out' }),
        ],
        [
            'checks-passed',
            createChecks(),
        ],
        [
            'checks-failed',
            createChecks({ conclusion: 'failure' }),
        ],
        [
            'codex-review-clean',
            createCodexReview('def'),
        ],
        [
            'codex-review-failed',
            createComment(),
        ],
    ])('reads %s', (event, body) => {
        const result = readForwardedEvent(body);

        expect(result).toMatchObject({
            event,
            pullRequestNumber: 7,
            agentChat: 'claude:session_01ABCdef',
        });
    });

    it.each([
        [
            'a pull request that was closed without a merge',
            createMerge({ merged: false }),
        ],
        [
            'another action of a pull request',
            createMerge({}, 'edited'),
        ],
        [
            'a pull request that another account opened with a copied marker',
            createMerge({ user: { login: 'attacker' } }),
        ],
        [
            'a pull request without a marker',
            createMerge({ body: 'Some text' }),
        ],
        [
            'a pull request without a description',
            createMerge({ body: null }),
        ],
        [
            'an approval of another account',
            createReview({ user: { login: 'attacker' } }),
        ],
        [
            'a review that is only a comment',
            createReview({ state: 'commented' }),
        ],
        [
            'the checks of a commit that is no longer the newest one',
            createChecks({ head_sha: 'old' }),
        ],
        [
            'the review of a commit that is no longer the newest one',
            createCodexReview('old'),
        ],
        [
            'cancelled checks',
            createChecks({ conclusion: 'cancelled' }),
        ],
        [
            'a run that a person started',
            createDeploy({ event: 'workflow_dispatch' }),
        ],
        [
            'a comment of another account',
            createComment({ user: { login: 'attacker' } }),
        ],
        [
            'a run of another workflow',
            createDeploy({ name: 'Other' }),
        ],
        [
            'a deploy of a commit that no pull request made',
            createDeploy({ head_sha: 'def' }),
        ],
        [
            'a deploy without the pull requests of its commit',
            createDeploy({}, null),
        ],
        [
            'an unknown event',
            { eventName: 'issues' },
        ],
        [
            'an event without a payload',
            { eventName: 'pull_request' },
        ],
    ])('skips %s', (_name, body) => {
        const result = readForwardedEvent(body);

        expect(result).toBeUndefined();
    });
});
