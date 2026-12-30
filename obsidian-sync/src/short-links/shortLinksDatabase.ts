import { DatabaseSync } from 'node:sqlite';

import { logger } from '../logger';
import type { SerializableDatabase } from '../vault-tools/sqlite/SerializableDatabase';

const SHORT_LINKS_SCHEMA = 'CREATE TABLE short_links (id TEXT PRIMARY KEY, url TEXT NOT NULL) STRICT, WITHOUT ROWID';

/** Only web pages: a `javascript:` or `data:` target must never become a redirect. */
export function isAllowedShortLinkTarget(url: string): boolean {
    if (!URL.canParse(url)) {
        return false;
    }

    const { protocol } = new URL(url);

    return protocol === 'https:' || protocol === 'http:';
}

/** Runs `run` on the database image in memory. */
function withDatabase<T>(image: Uint8Array, run: (db: SerializableDatabase) => T): T {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    try {
        db.deserialize(image);

        return run(db);
    } finally {
        db.close();
    }
}

export function createShortLinksDatabase(): Uint8Array {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    try {
        db.exec(SHORT_LINKS_SCHEMA);

        return db.serialize();
    } finally {
        db.close();
    }
}

/** The links by id. Rows with a target that is not allowed are skipped. */
export function readShortLinks(image: Uint8Array): Map<string, string> {
    const rows = withDatabase(image, (db) => db.prepare('SELECT id, url FROM short_links').all()) as { id: string; url: string }[];
    const links = new Map<string, string>();

    for (const { id, url } of rows) {
        if (!isAllowedShortLinkTarget(url)) {
            logger.warn({ id }, '⚠️ Skipping a short link with a target that is not http(s)');
            continue;
        }

        links.set(id, url);
    }

    return links;
}

/** The database image with one more link. Fails when the id is taken. */
export function addShortLink(image: Uint8Array, { id, url }: { id: string; url: string }): Uint8Array {
    return withDatabase(image, (db) => {
        db.prepare('INSERT INTO short_links (id, url) VALUES (?, ?)').run(id, url);

        return db.serialize();
    });
}
