import type { FastifyPluginCallback } from 'fastify';
import type { JWTVerifyGetKey } from 'jose';
import { isClaudeChatId } from 'senaev-utils/src/promptApi/chatMessageContract';
import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { parseBearerToken } from 'senaev-utils/src/utils/auth/bearerToken/bearerToken';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { SendChatMessage } from './chatMessageApi';
import { verifyGithubActionsToken } from './githubActionsToken';
import { readForwardedEvent } from './readForwardedEvent';

export const GITHUB_EVENT_PATH = '/github/event';

const CLAUDE_CHAT_PREFIX = 'claude:';

// AGENTS.md tells the agents what a message with this prefix is: change both together.
const MESSAGE_PREFIX = '🤖 GitHub Actions:';

export type GithubEventRouteOptions = {
    apiDomain: string;
    githubActionsKeys: JWTVerifyGetKey;
    sendChatMessage: SendChatMessage;
};

function parseChatId(agentChat: unknown): string | undefined {
    if (!isString(agentChat) || !agentChat.startsWith(CLAUDE_CHAT_PREFIX)) {
        return undefined;
    }

    const chatId = agentChat.slice(CLAUDE_CHAT_PREFIX.length);

    return isClaudeChatId(chatId) ? chatId : undefined;
}

/**
 * The message of an event, or `undefined` for an unknown event or wrong fields. The chats run
 * without approvals, so a message never holds text that other people can write, such as a title.
 */
function createEventMessage(repository: string, fields: Record<string, unknown>): string | undefined {
    const { event, pullRequestNumber } = fields;

    if (!isPositiveInteger(pullRequestNumber)) {
        return undefined;
    }

    const pullRequest = `${repository}#${pullRequestNumber}`;

    switch (event) {
    case 'pull-request-approved':
        return `👍 Pull request ${pullRequest} was approved.`;
    case 'pull-request-merged':
        return `🔀 Pull request ${pullRequest} was merged.`;
    case 'deploy-succeeded':
        return `✅ The deploy of pull request ${pullRequest} succeeded.`;
    case 'deploy-failed':
        return `❌ The deploy of pull request ${pullRequest} failed.`;
    case 'deploy-cancelled':
        return `⏭️ The deploy of pull request ${pullRequest} was cancelled. The next deploy includes its changes.`;
    default:
        return undefined;
    }
}

/**
 * GitHub Actions workflows call it with their OIDC token to forward an event of GitHub, see
 * `readForwardedEvent`. The repository comes from the token, not from the body.
 *
 * The old body, `{ "event": "<name>", "agentChat": "claude:session_...", "pullRequestNumber": 1 }`,
 * works until the workflow forwards the events.
 */
export const githubEventRoute: FastifyPluginCallback<GithubEventRouteOptions> = (instance, {
    apiDomain, githubActionsKeys, sendChatMessage,
}, done) => {
    instance.post<{ Body: unknown }>(GITHUB_EVENT_PATH, { constraints: { host: apiDomain } }, async (request, reply) => {
        const token = parseBearerToken(request.headers.authorization);

        if (token === undefined) {
            return reply.code(401).send({ error: 'Unauthorized' });
        }

        let repository: string;

        try {
            repository = await verifyGithubActionsToken({
                token,
                audience: `https://${apiDomain}`,
                keys: githubActionsKeys,
            });
        } catch (error) {
            request.log.warn({ error: stringifyUnknownError(error) }, '⛔ Rejected a token of GitHub Actions');

            return reply.code(401).send({ error: 'Unauthorized' });
        }

        const body = isObject(request.body) ? request.body : {};
        const fields = body.eventName === undefined ? body : readForwardedEvent(body);

        if (fields === undefined) {
            return reply.send({ status: 'skipped' });
        }

        const chatId = parseChatId(fields.agentChat);
        const message = createEventMessage(repository, fields);

        if (chatId === undefined || message === undefined) {
            return reply.code(400).send({ error: 'Unknown event, or wrong fields' });
        }

        const { event } = fields;

        try {
            await sendChatMessage({
                chatId,
                text: `${MESSAGE_PREFIX} ${message}`,
            });
        } catch (error) {
            request.log.error({
                repository,
                event,
                error: stringifyUnknownError(error),
            }, '❌ Could not tell the agent chat about a GitHub event');

            return reply.code(502).send({ error: 'The message was not sent' });
        }

        request.log.info({
            repository,
            event,
        }, '✉️ Told the agent chat about a GitHub event');

        return reply.send({ status: 'ok' });
    });

    done();
};
