import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { REPOSITORY_OWNER } from './githubActionsToken';

/** The GitHub App that opens the pull requests of the agents. */
const AGENTS_LOGIN = 'bot-senaev-com[bot]';

// Printed by scripts/agent-chat-marker.sh
const AGENT_CHAT_MARKER = /<!-- agent-chat: ([a-z]+:[0-9a-zA-Z_-]+) -->/;

type JsonObject = Record<string, unknown>;

export type AgentChatEvent = {
    event: string;
    pullRequestNumber: unknown;
    agentChat: string;
};

function toObject(value: unknown): JsonObject {
    return isObject(value) ? value : {};
}

function getLogin(user: unknown): unknown {
    return toObject(user).login;
}

function getDeployEventName(conclusion: unknown): string {
    switch (conclusion) {
    case 'success':
        return 'deploy-succeeded';
    case 'cancelled':
        return 'deploy-cancelled';
    default:
        return 'deploy-failed';
    }
}

function findEvent(body: JsonObject): { event: string; pullRequest: JsonObject } | undefined {
    const payload = toObject(body.payload);
    const pullRequest = toObject(payload.pull_request);

    switch (body.eventName) {
    case 'pull_request':
        return payload.action === 'closed' && pullRequest.merged === true
            ? {
                event: 'pull-request-merged',
                pullRequest,
            }
            : undefined;

    case 'pull_request_review': {
        const review = toObject(payload.review);

        // Anyone can submit an approving review in a public repository.
        return payload.action === 'submitted' && review.state === 'approved' && getLogin(review.user) === REPOSITORY_OWNER
            ? {
                event: 'pull-request-approved',
                pullRequest,
            }
            : undefined;
    }

    case 'workflow_run': {
        const run = toObject(payload.workflow_run);
        const isDeploy = payload.action === 'completed' && run.name === 'Deploy' && run.event === 'push';
        const commitPullRequests: unknown[] = Array.isArray(body.commitPullRequests) ? body.commitPullRequests : [];
        const deployed = commitPullRequests.map(toObject).find((candidate) => candidate.merge_commit_sha === run.head_sha);

        return isDeploy && deployed !== undefined
            ? {
                event: getDeployEventName(run.conclusion),
                pullRequest: deployed,
            }
            : undefined;
    }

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
    const found = findEvent(body);

    if (found === undefined) {
        return undefined;
    }

    const { event, pullRequest } = found;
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
