import type http from 'node:http';

import { isUnsignedIntegerInString } from 'senaev-utils/src/types/Number/UnsignedIntegerInString';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { LogEntry } from './proxy';
import type { ValueSource } from './rules';

export const CODEX_REVIEW_PATH = '/codex-review/';

export type CodexReviewOptions = {
    /** `owner/name` of the repositories the admin's token may comment on. */
    repositories: ReadonlySet<string>;
    appToken: ValueSource;
    adminCommentToken: string;
    log: (entry: LogEntry) => void;
};

export type CodexReviewRequest = { repository: string; pullRequest: string };

export type CodexReviewResult = { status: number; message: string };

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Posts `@codex review` with the admin's token, because Codex ignores comments of bots. Only on
 * an open pull request of an allowed repository from one of its own branches, once per head
 * commit.
 */
export function createCodexReview(options: CodexReviewOptions): (request: CodexReviewRequest) => Promise<CodexReviewResult> {
    const requested = new Set<string>();

    const github = (url: string, token: string, init: RequestInit = {}): Promise<Response> => {
        const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

        return fetch(url, {
            ...init,
            headers: {
                accept: 'application/vnd.github+json',
                authorization: `token ${token}`,
                'user-agent': 'llm-secrets',
                'x-github-api-version': '2022-11-28',
            },
            signal,
        });
    };

    return async ({ repository, pullRequest }) => {
        if (!options.repositories.has(repository)) {
            return {
                status: 403,
                message: `Codex reviews can be requested only in ${[...options.repositories].join(', ')}.`,
            };
        }

        if (!isUnsignedIntegerInString(pullRequest) || pullRequest === '0') {
            return {
                status: 400,
                message: 'The pull request must be a number.',
            };
        }

        const name = `${repository}#${pullRequest}`;
        const api = `https://api.github.com/repos/${repository}`;
        const appToken = await options.appToken();
        const pullResponse = await github(`${api}/pulls/${pullRequest}`, appToken);

        if (pullResponse.status === 404) {
            return {
                status: 404,
                message: `There is no pull request ${name}.`,
            };
        }

        if (!pullResponse.ok) {
            throw new Error(`Reading the pull request failed with status ${pullResponse.status}`);
        }

        const pull: unknown = await pullResponse.json();
        const head = readHead(pull);

        if (!head) {
            throw new Error('The pull request has no head commit');
        }

        if (head.state !== 'open') {
            return {
                status: 409,
                message: `Pull request ${name} is not open.`,
            };
        }

        if (head.repository !== repository) {
            return {
                status: 403,
                message: `Pull request ${name} comes from a fork.`,
            };
        }

        const commit = head.sha;
        const key = `${name}@${commit}`;

        if (requested.has(key)) {
            return {
                status: 409,
                message: `A Codex review of ${name} at ${commit.slice(0, 8)} was already requested. Push a new commit to request another.`,
            };
        }

        requested.add(key);

        const commentResponse = await github(`${api}/issues/${pullRequest}/comments`, options.adminCommentToken, {
            method: 'POST',
            body: JSON.stringify({ body: '@codex review' }),
        });

        options.log({
            event: 'codex-review',
            repository,
            pullRequest,
            commit,
            status: commentResponse.status,
        });

        if (!commentResponse.ok) {
            requested.delete(key);
            throw new Error(`Posting the comment failed with status ${commentResponse.status}`);
        }

        return {
            status: 201,
            message: `Requested a Codex review of ${name} at ${commit.slice(0, 8)}.`,
        };
    };
}

type Head = { state: unknown; sha: string; repository: unknown };

function readHead(pull: unknown): Head | undefined {
    if (!isObject(pull) || !isObject(pull.head)) {
        return undefined;
    }

    const { sha, repo } = pull.head;

    if (!isString(sha) || !isObject(repo)) {
        return undefined;
    }

    return {
        state: pull.state,
        sha,
        repository: repo.full_name,
    };
}

/** `POST /codex-review/<owner>/<name>/<pull request number>` */
export function createCodexReviewListener(options: CodexReviewOptions): http.RequestListener {
    const codexReview = createCodexReview(options);

    return (request, response) => {
        const reply = ({ status, message }: CodexReviewResult): void => {
            response.writeHead(status, { 'content-type': 'text/plain' }).end(`${message}\n`);
        };

        if (request.method !== 'POST') {
            reply({
                status: 405,
                message: 'Use POST.',
            });

            return;
        }

        const path = request.url?.slice(CODEX_REVIEW_PATH.length) ?? '';
        const separator = path.lastIndexOf('/');
        const review = {
            repository: path.slice(0, separator),
            pullRequest: path.slice(separator + 1),
        };

        codexReview(review).then(reply, (error: unknown) => {
            options.log({
                event: 'codex-review-error',
                ...review,
                error: error instanceof Error ? error.message : 'unknown error',
            });
            reply({
                status: 502,
                message: 'GitHub did not answer as expected; try again later.',
            });
        });
    };
}
