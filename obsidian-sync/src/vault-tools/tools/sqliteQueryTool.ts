import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import { readToolArguments, requiredNonEmptyString } from 'senaev-utils/src/toolServer/toolArguments';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { normalizeVaultPath } from '../access/vaultAccess';
import { readDownloadFile } from '../access/readDownloadBytes';
import { assertFilePath, MAX_FILE_BYTES } from '../access/vaultFiles';
import { readVaultToolArguments } from '../toolArguments';
import type { VaultToolsConfig } from '../vaultToolsConfig';
import { readSqlStatementArguments } from '../queryWorker/sqlArguments';
import { runSqliteQuery } from '../sqlite/runSqliteQuery';
import { publishSqlite } from '../sqlite/publishSqlite';

/** SQLite attaches at most 10 databases to one connection. */
const MAX_DATABASES = 10;
const SQLITE_EXTENSIONS = [
    '.sqlite',
    '.sqlite3',
    '.db',
];
const SQLITE_HEADER = 'SQLite format 3\0';

let activeQueries = 0;

export function parseSqliteQuery(input: unknown) {
    const args = readVaultToolArguments(input, 'sqlite_query');
    const statement = readSqlStatementArguments(args);

    if (!Array.isArray(args.databases) || args.databases.length < 1 || args.databases.length > MAX_DATABASES) {
        throw invalidArguments(`databases requires 1..${MAX_DATABASES} entries`);
    }

    const names = new Set<string>();
    const paths = new Set<string>();
    const databases = args.databases.map((value: unknown) => {
        const database = readToolArguments(value, [
            'name',
            'path',
            'expectedHash',
        ]);
        const name = requiredNonEmptyString(database, 'name');
        const lowerName = name.toLowerCase();
        const reserved = lowerName === 'main' || lowerName === 'temp' || lowerName.startsWith('sqlite_');

        if (!/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(name) || reserved || names.has(lowerName)) {
            throw invalidArguments('Database names must be unique SQL identifiers other than main, temp and sqlite_ names');
        }

        names.add(lowerName);
        const rawPath = requiredNonEmptyString(database, 'path');

        if (rawPath.length > 1024) {
            throw invalidArguments('Database paths must be at most 1024 characters');
        }

        const path = normalizeVaultPath(rawPath, 'path');
        const lowerPath = path.toLowerCase();

        if (!SQLITE_EXTENSIONS.some((extension) => lowerPath.endsWith(extension))) {
            throw invalidArguments(`Only ${SQLITE_EXTENSIONS.join(', ')} files are supported`);
        }

        if (paths.has(path)) {
            throw invalidArguments('Map each database file once');
        }

        paths.add(path);
        const { expectedHash } = database;

        if (expectedHash !== undefined && (!isString(expectedHash) || !/^[a-f0-9]{64}$/.test(expectedHash))) {
            throw invalidArguments('expectedHash must be a lowercase SHA-256 digest');
        }

        return {
            name,
            path,
            expectedHash: expectedHash === undefined ? null : expectedHash,
        };
    });

    const editable = databases.filter(({ expectedHash }) => expectedHash !== null);

    if (editable.length > 1) {
        throw invalidArguments('Only one database can have expectedHash: a statement edits at most one file');
    }

    return {
        databases,
        ...statement,
    };
}

/** Throws unless the bytes are a SQLite 3 database in rollback-journal mode (a WAL file needs its sidecars). */
function assertSqliteImage(bytes: Uint8Array, path: string) {
    const headerBytes = bytes.subarray(0, 16);
    const header = Buffer.from(headerBytes).toString('latin1');

    if (bytes.byteLength < 100 || header !== SQLITE_HEADER) {
        throw invalidArguments(`${path} is not a SQLite 3 database`);
    }

    if (bytes[18] !== 1 || bytes[19] !== 1) {
        throw invalidArguments(`${path} uses WAL mode; switch it to journal_mode=DELETE first`);
    }
}

export const sqliteQueryTool = createCommandAdapter(parseSqliteQuery, async (config: VaultToolsConfig, input, execution) => {
    if (activeQueries !== 0) {
        throw new CommandError('conflict', 'SQLite query capacity is busy; retry shortly', {
            reason: 'sqlite_query_capacity',
            retryable: true,
        });
    }

    activeQueries++;
    const start = performance.now();

    try {
        let totalBytes = 0;
        const sources: { name: string; path: string; hash: string; size: number }[] = [];
        const images: { name: string; base64: string }[] = [];

        for (const {
            name, path, expectedHash,
        } of input.databases) {
            assertFilePath(config, path);
            const source = await readDownloadFile(config, path, execution, {
                offset: 0,
                length: MAX_FILE_BYTES - totalBytes,
                maxBytes: MAX_FILE_BYTES - totalBytes,
            });

            if (expectedHash !== null && expectedHash !== source.hash) {
                throw new CommandError('conflict', 'Database changed; use its current hash', {
                    currentHash: source.hash,
                    hash: source.hash,
                });
            }

            totalBytes += source.size;
            assertSqliteImage(source.bytes, path);
            sources.push({
                name,
                path,
                hash: source.hash,
                size: source.size,
            });
            images.push({
                name,
                base64: Buffer.from(source.bytes).toString('base64'),
            });
        }

        const edited = input.databases.find(({ expectedHash }) => expectedHash !== null);
        const { database, ...result } = await runSqliteQuery({
            databases: images,
            writable: edited?.name ?? null,
            sql: input.sql,
            params: input.params,
            maxRows: input.maxRows,
        }, execution);

        execution.throwIfAborted();
        let changed = false;

        if (database !== null && edited !== undefined && edited.expectedHash !== null) {
            const publication = await publishSqlite({
                config,
                path: edited.path,
                expectedHash: edited.expectedHash,
                bytes: Buffer.from(database, 'base64'),
                execution,
            });
            const source = sources.find(({ path }) => path === edited.path)!;

            source.hash = publication.hash;
            source.size = publication.size;
            changed = true;
        }

        const hashes = sources.map(({ path, hash }) => {
            return {
                path,
                hash,
            };
        });

        return {
            ...result,
            databases: sources,
            hashes,
            ...hashes.length === 1 ? { hash: hashes[0]!.hash } : {},
            changed,
            durationMs: Math.round(performance.now() - start),
        };
    } finally {
        activeQueries--;
    }
});
