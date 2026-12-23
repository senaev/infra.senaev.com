import type { FastifyPluginCallback } from 'fastify';
import type { JWTVerifyGetKey } from 'jose';
import { isClaudeChatId } from 'senaev-utils/src/promptApi/chatMessageContract';
import { isPositiveInteger, type PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { parseBearerToken } from 'senaev-utils/src/utils/auth/bearerToken/bearerToken';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { SendChatMessage } from './chatMessageApi';
import { verifyPullRequestWorkflowToken } from './githubActionsToken';

export const PULL_REQUEST_MERGED_PATH = '/github/pull-request-merged';

const CLAUDE_CHAT_PREFIX = 'claude:';

export type PullRequestMergedRouteOptions = {
    apiDomain: string;
    keys: JWTVerifyGetKey;
    sendChatMessage: SendChatMessage;
};

type MergedPullRequest = {
    pullRequestNumber: PositiveInteger;
    chatId: string;
};

function parseMergedPullRequest(body: unknown): MergedPullRequest | undefined {
    if (!isObject(body)) {
        return undefined;
    }

    const { pullRequestNumber, agentChat } = body;

    if (!isPositiveInteger(pullRequestNumber) || !isString(agentChat) || !agentChat.startsWith(CLAUDE_CHAT_PREFIX)) {
        return undefined;
    }

    const chatId = agentChat.slice(CLAUDE_CHAT_PREFIX.length);

    if (!isClaudeChatId(chatId)) {
        return undefined;
    }

    return {
        pullRequestNumber,
        chatId,
    };
}

/**
 * A GitHub Actions workflow calls it when a pull request is merged, with its OIDC token, and the
 * chat that opened the pull request gets a message. The repository comes from the token, and the
 * message holds no text of the pull request, because the chats run without approvals.
 */
export const pullRequestMergedRoute: FastifyPluginCallback<PullRequestMergedRouteOptions> = (instance, {
    apiDomain, keys, sendChatMessage,
}, done) => {
    instance.post<{ Body: unknown }>(PULL_REQUEST_MERGED_PATH, { constraints: { host: apiDomain } }, async (request, reply) => {
        const token = parseBearerToken(request.headers.authorization);

        if (token === undefined) {
            return reply.code(401).send({ error: 'Unauthorized' });
        }

        let repository: string;

        try {
            repository = await verifyPullRequestWorkflowToken({
                token,
                audience: `https://${apiDomain}`,
                keys,
            });
        } catch (error) {
            request.log.warn({ error: stringifyUnknownError(error) }, '⛔ Rejected a token of GitHub Actions');

            return reply.code(401).send({ error: 'Unauthorized' });
        }

        const mergedPullRequest = parseMergedPullRequest(request.body);

        if (mergedPullRequest === undefined) {
            return reply.code(400).send({ error: 'The body must be {"pullRequestNumber": <number>, "agentChat": "claude:session_..."}' });
        }

        const { pullRequestNumber, chatId } = mergedPullRequest;

        try {
            await sendChatMessage({
                chatId,
                text: `Pull request ${repository}#${pullRequestNumber} was merged.`,
            });
        } catch (error) {
            request.log.error({
                repository,
                pullRequestNumber,
                error: stringifyUnknownError(error),
            }, '❌ Could not tell the agent chat about a merged pull request');

            return reply.code(502).send({ error: 'The message was not sent' });
        }

        request.log.info({
            repository,
            pullRequestNumber,
        }, '✉️ Told the agent chat about a merged pull request');

        return reply.send({ status: 'ok' });
    });

    done();
};
