import {
    describe, expect, it,
} from 'vitest';

import { readForwardedEvent } from './readForwardedEvent';

const PULL_REQUEST = {
    number: 7,
    merged: true,
    merge_commit_sha: 'abc',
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
    ])('reads %s', (event, body) => {
        const result = readForwardedEvent(body);

        expect(result).toEqual({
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
            'a deploy check of a pull request',
            createDeploy({ event: 'pull_request' }),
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
