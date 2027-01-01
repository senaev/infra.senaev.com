import type { FastifyPluginCallback } from 'fastify';
import type { JWTVerifyGetKey } from 'jose';
import { isClaudeChatId } from 'senaev-utils/src/promptApi/chatMessageContract';
import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { parseBearerToken } from 'senaev-utils/src/utils/auth/bearerToken/bearerToken';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isUuid } from 'senaev-utils/src/utils/String/Uuid/Uuid';

import type { AgentChatSenders } from './chatMessageApi';
import { verifyGithubActionsToken } from './githubActionsToken';
import { type AgentChatEvent, readForwardedEvent } from './readForwardedEvent';

export const GITHUB_EVENT_PATH = '/github/event';

const COMMIT_SHA = /^[0-9a-f]{40}$/;

// AGENTS.md tells the agents what a message with this prefix is: change both together.
const MESSAGE_PREFIX = '🤖 GitHub Actions:';

export type GithubEventRouteOptions = {
    apiDomain: string;
    githubActionsKeys: JWTVerifyGetKey;
    agentChatSenders: AgentChatSenders;
};

function parseAgentChat(agentChat: string): {
    agent: keyof AgentChatSenders;
    chatId: string;
} | undefined {
    const [
        agent,
        chatId,
        extra,
    ] = agentChat.split(':');

    if (chatId === undefined || extra !== undefined) {
        return undefined;
    }

    if (agent === 'claude' && isClaudeChatId(chatId)) {
        return {
            agent,
            chatId,
        };
    }

    if (agent === 'codex' && isUuid(chatId)) {
        return {
            agent,
            chatId,
        };
    }

    return undefined;
}

/**
 * The message of each event: first what happened, then `subject`, the pull request with the commit
 * if the event has one. The chats run without approvals, so a message never holds text that other
 * people can write, such as a title.
 */
const EVENT_MESSAGES: Record<AgentChatEvent['event'], (subject: string) => string> = {
    'pull-request-approved': (subject) => `👍 Approved: ${subject}.`,
    'pull-request-merged': (subject) => `🔀 Merged: ${subject}.`,
    'deploy-succeeded': (subject) => `✅ Deployed: ${subject}.`,
    'deploy-failed': (subject) => `❌ Deploy failed: ${subject}.`,
    'deploy-skipped': (subject) => `⏭️ Deploy skipped: ${subject}. A newer commit replaced it, and the next deploy includes its changes.`,
    'checks-passed': (subject) => `🟢 Checks passed: ${subject}.`,
    'checks-failed': (subject) => `🔴 Checks failed: ${subject}.`,
    'codex-review-clean': (subject) => `👌 Codex found no problems: ${subject}.`,
    'codex-review-findings': (subject) => `💬 Codex found problems: ${subject}.`,
    'codex-review-failed': (subject) => `⚠️ Codex could not review: ${subject}. Its comment there tells why.`,
};

/** The end of the subject with the commit, empty for an event without one. */
function formatCommit(commit: unknown): string {
    if (isString(commit) && COMMIT_SHA.test(commit)) {
        return `, commit ${commit.slice(0, 8)}`;
    }

    return '';
}

/**
 * GitHub Actions workflows call it with their OIDC token to forward an event of GitHub, see
 * `readForwardedEvent`. The repository comes from the token, not from the body.
 */
export const githubEventRoute: FastifyPluginCallback<GithubEventRouteOptions> = (instance, {
    apiDomain, githubActionsKeys, agentChatSenders,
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
        const agentChatEvent = readForwardedEvent(body);

        if (agentChatEvent === undefined) {
            return reply.send({ status: 'skipped' });
        }

        const {
            event, pullRequestNumber, commit, agentChat,
        } = agentChatEvent;
        const chat = parseAgentChat(agentChat);

        if (chat === undefined || !isPositiveInteger(pullRequestNumber)) {
            return reply.code(400).send({ error: 'Wrong agent chat or pull request number' });
        }

        const { agent, chatId } = chat;
        const message = EVENT_MESSAGES[event](`pull request ${repository}#${pullRequestNumber}${formatCommit(commit)}`);

        try {
            await agentChatSenders[agent]({
                chatId,
                text: `${MESSAGE_PREFIX} ${message}`,
            });
        } catch (error) {
            request.log.error({
                repository,
                event,
                agent,
                error: stringifyUnknownError(error),
            }, '❌ Could not tell the agent chat about a GitHub event');

            return reply.code(502).send({ error: 'The message was not sent' });
        }

        request.log.info({
            repository,
            event,
            agent,
        }, '✉️ Told the agent chat about a GitHub event');

        return reply.send({ status: 'ok' });
    });

    done();
};
