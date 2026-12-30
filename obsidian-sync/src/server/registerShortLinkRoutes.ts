import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import type { FastifyInstance } from 'fastify';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from '../logger';
import { isAllowedShortLinkTarget } from '../short-links/shortLinksDatabase';
import type { ShortLinksStore } from '../short-links/shortLinksStore';

const MAX_URL_LENGTH = 8192;

export function registerShortLinkRoutes(server: Pick<FastifyInstance, 'get' | 'post'>, shortLinks: ShortLinksStore): void {
    server.post<{ Body: unknown }>('/short_links', async (request, reply) => {
        const { body } = request;

        if (!isObjectOrArray(body)) {
            return reply
                .code(400)
                .send({
                    status: 'error',
                    message: 'Request body must be a JSON object',
                });
        }

        const { link } = body;

        if (!isString(link) || link.trim() === '') {
            return reply.code(400).send({
                status: 'error',
                message: 'Field "link" is required and must be a non-empty string',
            });
        }

        const trimmedLink = link.trim();

        if (trimmedLink.length > MAX_URL_LENGTH) {
            return reply.code(400).send({
                status: 'error',
                message: `Field "link" must not exceed ${MAX_URL_LENGTH} characters`,
            });
        }

        if (!isAllowedShortLinkTarget(trimmedLink)) {
            return reply
                .code(400)
                .send({
                    status: 'error',
                    message: 'Field "link" must be a valid http(s) URL',
                });
        }

        let id: string;

        try {
            id = await shortLinks.create(trimmedLink);
        } catch (error) {
            if (isCommandErrorWithCode(error, 'conflict')) {
                return reply.code(409).send({
                    status: 'error',
                    message: 'The short links database is being edited; retry shortly',
                });
            }

            logger.error(error, '❌ Failed to write short link to vault');

            return reply.code(500).send({
                status: 'error',
                message: 'Internal Server Error',
            });
        }

        logger.info({
            id,
            link: trimmedLink,
        }, '✅ Short link added');

        return reply.code(201).send({
            status: 'ok',
            id,
        });
    });

    server.get<{ Params: { id: string } }>('/short_links/:id', async (request, reply) => {
        const id = request.params.id.trim();

        if (!id) {
            return reply.code(400).send({
                status: 'error',
                message: 'Missing short link id',
            });
        }

        let url: string | null;

        try {
            url = await shortLinks.getUrl(id);
        } catch (error) {
            logger.error(error, '❌ Failed to read short_links file');

            return reply.code(500).send({
                status: 'error',
                message: 'Internal Server Error',
            });
        }

        if (url === null) {
            return reply.code(404).send({
                status: 'error',
                message: 'Short link not found',
            });
        }

        return reply.code(200).send({
            status: 'ok',
            url,
        });
    });
}
