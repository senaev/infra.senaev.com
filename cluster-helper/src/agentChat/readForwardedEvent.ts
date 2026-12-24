import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { REPOSITORY_OWNER } from './githubActionsToken';

/** The GitHub App that opens the pull requests of the agents. */
const AGENTS_LOGIN = 'bot-senaev-com[bot]';

// Printed by scripts/agent-chat-marker.sh
const AGENT_CHAT_MARKER = /<!-- agent-chat: ([a-z]+:[0-9a-zA-Z_-]+) -->/;

type JsonObject = Record<string, unknown>;

type EventName =
    | 'pull-request-approved'
    | 'pull-request-merged'
    | 'deploy-succeeded'
    | 'deploy-failed'
    | 'deploy-cancelled';

export type AgentChatEvent = {
    event: EventName;
    pullRequestNumber: unknown;
    agentChat: string;
};

function toObject(value: unknown): JsonObject {
    return isObject(value) ? value : {};
}

function getLogin(user: unknown): unknown {
    return toObject(user).login;
}

function getDeployEventName(conclusion: unknown): EventName {
    switch (conclusion) {
    case 'success':
        return 'deploy-succeeded';
    case 'cancelled':
        return 'deploy-cancelled';
    default:
        return 'deploy-failed';
    }
}

type PullRequestEvent = { event: EventName; pullRequest: JsonObject };

function readMerge(payload: JsonObject): PullRequestEvent | undefined {
    const pullRequest = toObject(payload.pull_request);

    if (payload.action !== 'closed' || pullRequest.merged !== true) {
        return undefined;
    }

    return {
        event: 'pull-request-merged',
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
        pullRequest: toObject(payload.pull_request),
    };
}

function readDeploy(payload: JsonObject, commitPullRequests: unknown): PullRequestEvent | undefined {
    const run = toObject(payload.workflow_run);

    if (payload.action !== 'completed' || run.name !== 'Deploy' || run.event !== 'push') {
        return undefined;
    }

    if (!Array.isArray(commitPullRequests)) {
        return undefined;
    }

    const pullRequest = commitPullRequests.map(toObject).find((candidate) => candidate.merge_commit_sha === run.head_sha);

    if (pullRequest === undefined) {
        return undefined;
    }

    return {
        event: getDeployEventName(run.conclusion),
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
        return readDeploy(payload, body.commitPullRequests);
    default:
        return undefined;
    }
}

/**
 * Reads an event that a workflow forwarded as it got it from GitHub:
 * `{ eventName, payload, commitPullRequests }`, where `commitPullRequests` are the pull requests of
 * the commit of a `workflow_run`. Returns `undefined` when no agent chat has to know about it.
 */
export function readForwardedEvent(body: JsonObject): AgentChatEvent | undefined {
    const pullRequestEvent = readPullRequestEvent(body);

    if (pullRequestEvent === undefined) {
        return undefined;
    }

    const { event, pullRequest } = pullRequestEvent;
    const { body: description, number: pullRequestNumber } = pullRequest;
    const agentChat = isString(description) ? AGENT_CHAT_MARKER.exec(description)?.[1] : undefined;

    // The marker alone is not trusted: anyone can copy it into a pull request from a fork.
    if (agentChat === undefined || getLogin(pullRequest.user) !== AGENTS_LOGIN) {
        return undefined;
    }

    return {
        event,
        pullRequestNumber,
        agentChat,
    };
}
