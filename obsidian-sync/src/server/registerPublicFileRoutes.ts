import { basename, extname } from 'node:path';

import type { FastifyInstance, FastifyReply } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import { isString } from 'senaev-utils/src/utils/String/isString';

import {
    getMimeTypeByExtension,
    MARKDOWN_MIME_TYPE,
} from '../public-files/getMimeTypeByExtension';
import { logger } from '../logger';
import { findFileByName } from '../vault-store/findFileByName';
import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { PUBLIC_FOLDER } from '../vaultPaths';

type PublicFiles = Pick<VaultFileManager, 'list' | 'read'>;

type PublicFileQuery = {
    note?: unknown;
    file?: unknown;
};

function notFound(reply: FastifyReply): FastifyReply {
    return reply.code(404).type('text/plain').send('Not found');
}

function badRequest(reply: FastifyReply, message: string): FastifyReply {
    return reply.code(400).type('text/plain').send(message);
}

/** Answers with the file called `name` in any folder below PUBLIC_FOLDER. */
async function sendPublicFile({
    files, name, mimeType, reply,
}: {
    files: PublicFiles;
    name: string;
    mimeType: string;
    reply: FastifyReply;
}): Promise<FastifyReply> {
    const execution = createCommandExecution();

    try {
        const path = await findFileByName({
            files,
            folder: PUBLIC_FOLDER,
            name,
            execution,
        });

        if (path === undefined) {
            return notFound(reply);
        }

        const content = await files.read({
            path,
            maxBytes: Infinity,
            execution,
        });

        return reply.code(200).type(mimeType).send(content);
    } catch (error) {
        // The file was removed after it was found.
        if (isCommandErrorWithCode(error, 'not_found')) {
            return notFound(reply);
        }

        logger.error(error, '❌ Failed to read a public file from vault');

        return reply.code(500).type('text/plain').send('Internal Server Error');
    }
}

/**
 * `?note=<name>` looks up `<name>.md` and always returns it as markdown, while
 * `?file=<name.ext>` requires an extension and picks the MIME type from it.
 *
 * `basename` strips any directory component, so a crafted `note`/`file` value
 * cannot escape PUBLIC_FOLDER.
 */
function servePublicFile({
    files, query, reply,
}: {
    files: PublicFiles;
    query: PublicFileQuery;
    reply: FastifyReply;
}): FastifyReply | Promise<FastifyReply> {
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

        return sendPublicFile({
            files,
            name: safeName.endsWith('.md') ? safeName : `${safeName}.md`,
            mimeType: MARKDOWN_MIME_TYPE,
            reply,
        });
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

        return sendPublicFile({
            files,
            name: safeName,
            mimeType: getMimeTypeByExtension(extension),
            reply,
        });
    }

    return badRequest(reply, 'Missing required query parameter: "note" or "file"');
}

/**
 * The published notes and files. Only for the scope of `PUBLISHED_FILE_CALLERS` (nextjs-app): see
 * `registerVaultServerRoutes`.
 */
export function registerPublicFileRoutes(server: Pick<FastifyInstance, 'get'>, files: PublicFiles): void {
    // Only the root: the listener is shared with the vault API, so a catch-all would collide with
    // its routes. nextjs-app asks for `/?note=` and `/?file=`.
    server.get<{ Querystring: PublicFileQuery }>('/', (request, reply) => servePublicFile({
        files,
        query: request.query,
        reply,
    }));
}
