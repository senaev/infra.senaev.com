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
import { type AgentChatEvent, readForwardedEvent } from './readForwardedEvent';

export const GITHUB_EVENT_PATH = '/github/event';

const CLAUDE_CHAT_PREFIX = 'claude:';

const COMMIT_SHA = /^[0-9a-f]{40}$/;

// AGENTS.md tells the agents what a message with this prefix is: change both together.
const MESSAGE_PREFIX = '🤖 GitHub Actions:';

export type GithubEventRouteOptions = {
    apiDomain: string;
    githubActionsKeys: JWTVerifyGetKey;
    sendChatMessage: SendChatMessage;
};

function parseChatId(agentChat: string): string | undefined {
    if (!agentChat.startsWith(CLAUDE_CHAT_PREFIX)) {
        return undefined;
    }

    const chatId = agentChat.slice(CLAUDE_CHAT_PREFIX.length);

    return isClaudeChatId(chatId) ? chatId : undefined;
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
    'deploy-cancelled': (subject) => `⏭️ Deploy cancelled: ${subject}. The next deploy includes its changes.`,
    'checks-passed': (subject) => `🟢 Checks passed: ${subject}.`,
    'checks-failed': (subject) => `🔴 Checks failed: ${subject}.`,
    'codex-review-clean': (subject) => `👌 Codex found no problems: ${subject}.`,
    'codex-review-findings': (subject) => `💬 Codex found problems: ${subject}.`,
    'codex-review-failed': (subject) => `⚠️ Codex could not review: ${subject}. Its comment there tells why.`,
};

/** The end of the subject with the commit, empty for an event without one. */
function formatCommit(commit: unknown): string {
    return isString(commit) && COMMIT_SHA.test(commit) ? `, commit ${commit.slice(0, 8)}` : '';
}

/**
 * GitHub Actions workflows call it with their OIDC token to forward an event of GitHub, see
 * `readForwardedEvent`. The repository comes from the token, not from the body.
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
        const agentChatEvent = readForwardedEvent(body);

        if (agentChatEvent === undefined) {
            return reply.send({ status: 'skipped' });
        }

        const {
            event, pullRequestNumber, commit, agentChat,
        } = agentChatEvent;
        const chatId = parseChatId(agentChat);

        if (chatId === undefined || !isPositiveInteger(pullRequestNumber)) {
            return reply.code(400).send({ error: 'Wrong agent chat or pull request number' });
        }

        const message = EVENT_MESSAGES[event](`pull request ${repository}#${pullRequestNumber}${formatCommit(commit)}`);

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
