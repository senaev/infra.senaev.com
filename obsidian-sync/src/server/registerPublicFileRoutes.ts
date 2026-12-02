import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

import type { FastifyInstance, FastifyReply } from 'fastify';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';

import { findFileRecursively } from '../public-files/findFileRecursively';
import {
    getMimeTypeByExtension,
    MARKDOWN_MIME_TYPE,
} from '../public-files/getMimeTypeByExtension';
import { logger } from '../logger';
import { PUBLIC_DIR } from '../vaultPaths';

import { PUBLISHED_FILE_CALLERS } from './callers';

type PublicFileQuery = {
    note?: unknown;
    file?: unknown;
};

function badRequest(reply: FastifyReply, message: string): FastifyReply {
    return reply.code(400).type('text/plain').send(message);
}

/**
 * `?note=<name>` looks up `<name>.md` and always returns it as markdown, while
 * `?file=<name.ext>` requires an extension and picks the MIME type from it.
 *
 * `basename` strips any directory component, so a crafted `note`/`file` value
 * cannot escape PUBLIC_DIR.
 */
async function servePublicFile(
    query: PublicFileQuery,
    reply: FastifyReply
): Promise<FastifyReply> {
    const { note, file } = query;

    if (note !== undefined && file !== undefined) {
        return badRequest(reply, 'Use either "note" or "file" parameter, not both');
    }

    if (note !== undefined) {
        if (!isString(note) || note.trim() === '') {
            return badRequest(reply, 'Parameter "note" must not be empty');
        }

        const trimmedNote = note.trim();

        const safeName = basename(trimmedNote);
        const fileName = safeName.endsWith('.md') ? safeName : `${safeName}.md`;
        const filePath = findFileRecursively(PUBLIC_DIR, fileName);

        if (!filePath) {
            return reply.code(404).type('text/plain').send('Not found');
        }

        try {
            const content = await readFile(filePath, 'utf8');

            return reply.code(200).type(MARKDOWN_MIME_TYPE).send(content);
        } catch (error) {
            logger.error(error, '❌ Failed to read note from vault');

            return reply.code(500).type('text/plain').send('Internal Server Error');
        }
    }

    if (file !== undefined) {
        if (!isString(file) || file.trim() === '') {
            return badRequest(reply, 'Parameter "file" must not be empty');
        }

        const trimmedFile = file.trim();

        const safeName = basename(trimmedFile);
        const extension = extname(safeName).toLowerCase();

        if (!extension) {
            return badRequest(reply, 'Parameter "file" must include a file extension');
        }

        const filePath = findFileRecursively(PUBLIC_DIR, safeName);

        if (!filePath) {
            return reply.code(404).type('text/plain').send('Not found');
        }

        try {
            const content = await readFile(filePath);
            const response = reply.code(200);
            const mimeType = getMimeTypeByExtension(extension);

            return response.type(mimeType).send(content);
        } catch (error) {
            logger.error(error, '❌ Failed to read file from vault');

            return reply.code(500).type('text/plain').send('Internal Server Error');
        }
    }

    return badRequest(reply, 'Missing required query parameter: "note" or "file"');
}

/**
 * The published notes and files, for nextjs-app only. Register it in its own scope: the allowlist
 * covers every route of the scope.
 */
export function registerPublicFileRoutes(server: Pick<FastifyInstance, 'addHook' | 'get'>): void {
    // First, so the check covers the route below.
    registerMtlsCallerAllowlist(server, PUBLISHED_FILE_CALLERS);
    // Only the root: the listener is shared with the vault API, so a catch-all would collide with
    // its routes. nextjs-app asks for `/?note=` and `/?file=`.
    server.get<{ Querystring: PublicFileQuery }>('/', (request, reply) => servePublicFile(request.query, reply));
}
