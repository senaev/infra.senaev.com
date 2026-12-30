import {
    mkdirSync, realpathSync, statSync,
} from 'node:fs';
import { join, sep } from 'node:path';

import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

import { logger } from '../logger';
import { PUBLIC_STATIC_DIR } from '../vaultPaths';

export const PUBLIC_STATIC_PREFIX = '/public-static/';

/**
 * Serves `<vault>/public-static` byte-for-byte, preserving the directory
 * layout: `GET /public-static/folder/index.html` reads
 * `<vault>/public-static/folder/index.html`. This is what backs
 * https://static.senaev.com, which Traefik rewrites onto this prefix before
 * passing it to cluster-helper, which in turn proxies it here.
 *
 * @fastify/static does the work on purpose rather than a hand-written file
 * read. Because the request path is meaningful here — unlike the `?file=`
 * route, which throws away everything but the basename — serving these files
 * safely means resolving the path and proving it stayed inside the root. The
 * vault holds private notes, so a `..` segment or a stray symlink that escaped
 * would leak all of them. It also brings ETag, Last-Modified, Range support
 * and streaming, none of which the `?file=` route has.
 *
 * So this is the one reader of the vault that does not use `VaultStore`: the
 * plugin can read only from the disk. It never writes a file.
 */
export function registerPublicStaticRoutes(server: Pick<FastifyInstance, 'register'>): void {
    // @fastify/static throws at registration if the root is missing, and the
    // directory only appears once the user creates it in Obsidian. Idempotent:
    // an existing directory is left untouched.
    mkdirSync(PUBLIC_STATIC_DIR, { recursive: true });

    // Resolved once so the check below compares like with like: realpathSync
    // expands every symlink in a path, so a resolved file would never match an
    // unresolved root if the vault itself ever sat behind one.
    const realRoot = realpathSync(PUBLIC_STATIC_DIR);

    server.register(fastifyStatic, {
        root: PUBLIC_STATIC_DIR,
        prefix: PUBLIC_STATIC_PREFIX,
        // `/folder/` and `/folder` both resolve to `/folder/index.html`.
        index: ['index.html'],
        // A missing index must 404 rather than reveal the directory contents.
        list: false,
        dotfiles: 'deny',
        etag: true,
        lastModified: true,
        /**
         * Confines the response to files that really live under the root.
         *
         * The plugin already blocks `..` in the request path, but it resolves
         * symlinks by simply opening whatever they point at. One symlink placed
         * in `public-static` — by hand, or by a sync client — would publish
         * every private note in the vault. Comparing real paths is the only way
         * to catch that, because the requested path looks innocent either way.
         */
        allowedPath: (pathName: string): boolean => {
            try {
                const candidatePath = join(realRoot, pathName);

                let realPath = realpathSync(candidatePath);

                // The static plugin selects an index after allowedPath. Validate that
                // file too, rather than authorizing only its containing directory.
                if (statSync(realPath).isDirectory()) {
                    const indexPath = join(realPath, 'index.html');

                    realPath = realpathSync(indexPath);
                }

                // The separator stops a sibling such as `public-static-private` from passing.
                return realPath === realRoot || realPath.startsWith(`${realRoot}${sep}`);
            } catch {
                // Missing or unverifiable paths fail closed with the normal 404.
                return false;
            }
        },
    });

    logger.info({ publicStaticDir: PUBLIC_STATIC_DIR }, '✅ Public static routes registered');
}
