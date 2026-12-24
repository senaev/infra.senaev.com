import { join } from 'node:path';

import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { OBSIDIAN_VAULT_PATH } from './env';

/** Only files under this folder of the vault are exposed by the `?note=`/`?file=` routes. */
export const PUBLIC_FOLDER: RelativePath = 'public';

/**
 * Served byte-for-byte under `GET /public-static/*`, keeping the directory
 * layout intact. Unlike PUBLIC_FOLDER, where only a file's basename matters, the
 * request path here maps directly onto a path inside this directory.
 */
export const PUBLIC_STATIC_DIR = join(OBSIDIAN_VAULT_PATH, 'public-static');

/** The database behind the short link routes, in the vault; obsidian-sqlite_query can read and edit it. */
export const SHORT_LINKS_FILE_PATH: RelativePath = 'short_links/short_links.sqlite';

/**
 * `note path -> pushed content hash` map that survives a restart, so a new pod does not
 * re-push every tracked note just to be told nothing changed.
 *
 * Deliberately not a markdown file and deliberately not next to any note: it is machine
 * state, and keeping it under the vault plugins folder keeps it out of search results,
 * out of the graph, and out of the vault walk, which only looks at `.md`.
 */
export const TELEGRAM_SYNC_HASHES_FILE_PATH = join(
    OBSIDIAN_VAULT_PATH,
    'plugins',
    'senaev-personal-tools',
    'telegram-sync-hashes.json'
);
