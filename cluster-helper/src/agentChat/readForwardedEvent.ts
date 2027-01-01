import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { REPOSITORY_OWNER } from './githubActionsToken';
import { type CodexReviewResult, readCodexReviewResult } from './readCodexReviewResult';

/** The GitHub App that opens the pull requests of the agents. */
const AGENTS_LOGIN = 'bot-senaev-com[bot]';

const CODEX_LOGIN = 'chatgpt-codex-connector[bot]';

// Printed by scripts/agent-chat-marker.sh
const AGENT_CHAT_MARKER = /<!-- agent-chat: ([a-z]+:[0-9a-zA-Z_-]+) -->/;

type EventName =
    | 'pull-request-approved'
    | 'pull-request-merged'
    | 'deploy-succeeded'
    | 'deploy-failed'
    | 'deploy-skipped'
    | 'checks-passed'
    | 'checks-failed'
    | CodexReviewResult['event'];

export type AgentChatEvent = {
    event: EventName;
    pullRequestNumber: unknown;
    /** The commit of the checks or of the review, `null` for another event. */
    commit: unknown;
    agentChat: string;
};

function toObject(value: unknown): JsonObject {
    if (isObject(value)) {
        return value;
    }

    return {};
}

function getLogin(user: unknown): unknown {
    return toObject(user).login;
}

function getDeployEventName(conclusion: unknown): EventName {
    switch (conclusion) {
    case 'success':
        return 'deploy-succeeded';
    // A newer commit replaced the run: GitHub cancels a waiting one, and a started one cancels itself.
    case 'cancelled':
        return 'deploy-skipped';
    default:
        return 'deploy-failed';
    }
}

type PullRequestEvent = Pick<AgentChatEvent, 'event' | 'commit'> & { pullRequest: JsonObject };

function readMerge(payload: JsonObject): PullRequestEvent | undefined {
    const pullRequest = toObject(payload.pull_request);

    if (payload.action !== 'closed' || pullRequest.merged !== true) {
        return undefined;
    }

    return {
        event: 'pull-request-merged',
        commit: null,
        pullRequest,
    };
}

function readApproval(payload: JsonObject): PullRequestEvent | undefined {
    const review = toObject(payload.review);

    if (payload.action !== 'submitted' || review.state !== 'approved') {
        return undefined;
    }

    // Anyone can submit an approving review in a public repository.
    if (getLogin(review.user) !== REPOSITORY_OWNER) {
        return undefined;
    }

    return {
        event: 'pull-request-approved',
        commit: null,
        pullRequest: toObject(payload.pull_request),
    };
}

function readDeploy(run: JsonObject, pullRequests: JsonObject[]): PullRequestEvent | undefined {
    const pullRequest = pullRequests.find((candidate) => candidate.merge_commit_sha === run.head_sha);

    if (pullRequest === undefined) {
        return undefined;
    }

    return {
        event: getDeployEventName(run.conclusion),
        commit: null,
        pullRequest,
    };
}

function readChecks(run: JsonObject, pullRequests: JsonObject[]): PullRequestEvent | undefined {
    // A pull request with a newer commit gets the result of that commit.
    const pullRequest = pullRequests.find((candidate) => toObject(candidate.head).sha === run.head_sha);

    // GitHub cancels a waiting run when a newer one replaces it.
    if (pullRequest === undefined || run.conclusion === 'cancelled') {
        return undefined;
    }

    return {
        event: run.conclusion === 'success' ? 'checks-passed' : 'checks-failed',
        commit: run.head_sha,
        pullRequest,
    };
}

/** The Deploy workflow runs the checks of a pull request, and deploys a push to `main`. */
function readDeployWorkflowRun(payload: JsonObject, commitPullRequests: unknown): PullRequestEvent | undefined {
    const run = toObject(payload.workflow_run);

    if (payload.action !== 'completed' || run.name !== 'Deploy' || !Array.isArray(commitPullRequests)) {
        return undefined;
    }

    const pullRequests = commitPullRequests.map(toObject);

    switch (run.event) {
    case 'push':
        return readDeploy(run, pullRequests);
    case 'pull_request':
        return readChecks(run, pullRequests);
    default:
        return undefined;
    }
}

function readCodexReview(payload: JsonObject, commentPullRequest: unknown): PullRequestEvent | undefined {
    const comment = toObject(payload.comment);
    const pullRequest = toObject(commentPullRequest);

    if (getLogin(comment.user) !== CODEX_LOGIN) {
        return undefined;
    }

    const result = readCodexReviewResult({
        action: payload.action,
        text: comment.body,
        previousText: toObject(toObject(payload.changes).body).from,
    });

    if (result === undefined) {
        return undefined;
    }

    // A pull request with a newer commit gets the review of that commit.
    if (result.commit !== null && result.commit !== toObject(pullRequest.head).sha) {
        return undefined;
    }

    return {
        ...result,
        pullRequest,
    };
}

function readPullRequestEvent(body: JsonObject): PullRequestEvent | undefined {
    const payload = toObject(body.payload);

    switch (body.eventName) {
    case 'pull_request':
        return readMerge(payload);
    case 'pull_request_review':
        return readApproval(payload);
    case 'workflow_run':
        return readDeployWorkflowRun(payload, body.commitPullRequests);
    case 'issue_comment':
        return readCodexReview(payload, body.commentPullRequest);
    default:
        return undefined;
    }
}

/**
 * Reads an event that a workflow forwarded as it got it from GitHub:
 * `{ eventName, payload, commitPullRequests, commentPullRequest }`. `commitPullRequests` are the pull
 * requests of the commit of a `workflow_run`, `commentPullRequest` is the one of an `issue_comment`.
 * Returns `undefined` when no agent chat has to know about it.
 */
export function readForwardedEvent(body: JsonObject): AgentChatEvent | undefined {
    const pullRequestEvent = readPullRequestEvent(body);

    if (pullRequestEvent === undefined) {
        return undefined;
    }

    const {
        event, commit, pullRequest,
    } = pullRequestEvent;
    const { body: description, number: pullRequestNumber } = pullRequest;
    const agentChat = isString(description) ? AGENT_CHAT_MARKER.exec(description)?.[1] : undefined;

    // The marker alone is not trusted: anyone can copy it into a pull request from a fork.
    if (agentChat === undefined || getLogin(pullRequest.user) !== AGENTS_LOGIN) {
        return undefined;
    }

    return {
        event,
        pullRequestNumber,
        commit,
        agentChat,
    };
}
