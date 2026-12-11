import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createCodexReview } from './codexReview';
import type { LogEntry } from './proxy';

const REPOSITORY = 'owner/repo';
const COMMIT = '0123456789abcdef';

afterEach(() => {
    vi.unstubAllGlobals();
});

function pull(overrides: Record<string, unknown> = {}): Response {
    const body = JSON.stringify({
        state: 'open',
        head: {
            sha: COMMIT,
            repo: { full_name: REPOSITORY },
        },
        ...overrides,
    });

    return new Response(body, { status: 200 });
}

function status(code: number): Response {
    return new Response('{}', { status: code });
}

function fetchReturning(...responses: Response[]) {
    const fetchMock = vi.fn<typeof fetch>();

    for (const response of responses) {
        fetchMock.mockResolvedValueOnce(response);
    }

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

function createReview(logs: LogEntry[] = []) {
    const codexReview = createCodexReview({
        repositories: new Set([
            REPOSITORY,
            'owner/other',
        ]),
        appToken: () => Promise.resolve('app-token'),
        adminCommentToken: 'admin-token',
        log: (entry) => logs.push(entry),
    });

    return (pullRequest: string, repository = REPOSITORY) => codexReview({
        repository,
        pullRequest,
    });
}

function call(fetchMock: ReturnType<typeof fetchReturning>, index: number) {
    const [
        url,
        init,
    ] = fetchMock.mock.calls[index] ?? [];
    const headers = init?.headers as Record<string, string> | undefined;

    return {
        url,
        method: init?.method,
        body: init?.body,
        authorization: headers?.authorization,
    };
}

describe('createCodexReview', () => {
    it('reads the pull request with the app token and comments with the admin token', async () => {
        const open = pull();
        const created = status(201);
        const fetchMock = fetchReturning(open, created);
        const logs: LogEntry[] = [];
        const review = createReview(logs);

        const result = await review('7');

        expect(result).toEqual({
            status: 201,
            message: 'Requested a Codex review of owner/repo#7 at 01234567.',
        });

        const read = call(fetchMock, 0);
        const comment = call(fetchMock, 1);

        expect(read).toEqual({
            url: 'https://api.github.com/repos/owner/repo/pulls/7',
            method: undefined,
            body: undefined,
            authorization: 'token app-token',
        });
        expect(comment).toEqual({
            url: 'https://api.github.com/repos/owner/repo/issues/7/comments',
            method: 'POST',
            body: '{"body":"@codex review"}',
            authorization: 'token admin-token',
        });
        expect(logs).toEqual([
            {
                event: 'codex-review',
                repository: REPOSITORY,
                pullRequest: '7',
                commit: COMMIT,
                status: 201,
            },
        ]);
    });

    it('refuses a repository that is not allowed, without calling GitHub', async () => {
        const fetchMock = fetchReturning();
        const review = createReview();

        for (const repository of [
            'someone/repo',
            'owner/repo/extra',
            'owner',
            '',
        ]) {
            const result = await review('7', repository);

            expect(result).toEqual({
                status: 403,
                message: 'Codex reviews can be requested only in owner/repo, owner/other.',
            });
        }

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('uses the repository of the request', async () => {
        const otherPull = pull({
            head: {
                sha: COMMIT,
                repo: { full_name: 'owner/other' },
            },
        });
        const created = status(201);
        const fetchMock = fetchReturning(otherPull, created);
        const review = createReview();

        const result = await review('7', 'owner/other');
        const comment = call(fetchMock, 1);

        expect(result.status).toBe(201);
        expect(comment.url).toBe('https://api.github.com/repos/owner/other/issues/7/comments');
    });

    it('refuses anything but a pull request number, without calling GitHub', async () => {
        const fetchMock = fetchReturning();
        const review = createReview();

        for (const value of [
            '',
            '0',
            '07',
            '7/comments',
            '-1',
            '1.5',
        ]) {
            const result = await review(value);

            expect(result.status).toBe(400);
        }

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a missing, closed or fork pull request without commenting', async () => {
        const missingResponse = status(404);
        const closedResponse = pull({ state: 'closed' });
        const forkResponse = pull({
            head: {
                sha: COMMIT,
                repo: { full_name: 'someone/fork' },
            },
        });
        const fetchMock = fetchReturning(missingResponse, closedResponse, forkResponse);
        const review = createReview();

        const missing = await review('1');
        const closed = await review('2');
        const fork = await review('3');

        expect([
            missing.status,
            closed.status,
            fork.status,
        ]).toEqual([
            404,
            409,
            403,
        ]);
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('requests a review once per head commit', async () => {
        const first = pull();
        const firstCreated = status(201);
        const same = pull();
        const pushed = pull({
            head: {
                sha: 'fedcba9876543210',
                repo: { full_name: REPOSITORY },
            },
        });
        const pushedCreated = status(201);
        const fetchMock = fetchReturning(first, firstCreated, same, pushed, pushedCreated);
        const review = createReview();

        const firstResult = await review('7');
        const againResult = await review('7');
        const pushedResult = await review('7');

        expect([
            firstResult.status,
            againResult.status,
            pushedResult.status,
        ]).toEqual([
            201,
            409,
            201,
        ]);
        expect(fetchMock).toHaveBeenCalledTimes(5);
    });

    it('allows a retry when posting the comment failed', async () => {
        const first = pull();
        const forbidden = status(403);
        const retried = pull();
        const created = status(201);

        fetchReturning(first, forbidden, retried, created);
        const review = createReview();
        const failed = review('7');

        await expect(failed).rejects.toThrow('Posting the comment failed with status 403');

        const retry = await review('7');

        expect(retry.status).toBe(201);
    });
});
