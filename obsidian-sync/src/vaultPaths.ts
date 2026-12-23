import { join } from 'node:path';

import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { OBSIDIAN_VAULT_PATH } from './env';

/** Only files under this directory are exposed by the `?note=`/`?file=` routes. */
export const PUBLIC_DIR = join(OBSIDIAN_VAULT_PATH, 'public');

/**
 * Served byte-for-byte under `GET /public-static/*`, keeping the directory
 * layout intact. Unlike PUBLIC_DIR, where only a file's basename matters, the
 * request path here maps directly onto a path inside this directory.
 */
export const PUBLIC_STATIC_DIR = join(OBSIDIAN_VAULT_PATH, 'public-static');

/**
 * The note that receives reminders created via `POST /reminders`, the vault's
 * default place for new reminders. Relative to the vault.
 */
export const REMINDERS_FILE_PATH: RelativePath = '@senaev/reminders/reminders_stream.md';

/**
 * Receives each job search round's answer through `POST /job-search/recommendations`, from
 * cluster-helper's job search round (`cluster-helper/src/jobSearchRound/`), which posts the same text to Telegram: the note
 * never depends on an LLM copying it. Relative to the vault.
 */
export const JOB_SEARCH_RECOMMENDATIONS_LOG_PATH: RelativePath = '@senaev/My Career/Job Search Framework/LLM Recommendations Log.md';

/** The database behind the short link routes; obsidian-sqlite_query can read and edit it. */
export const SHORT_LINKS_FILE_PATH = join(OBSIDIAN_VAULT_PATH, 'short_links', 'short_links.sqlite');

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
