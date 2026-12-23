import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import {
    readToolArguments, requiredNonEmptyString, type ToolArguments,
} from 'senaev-utils/src/toolServer/toolArguments';
import { readExpectedHash } from 'senaev-utils/src/toolServer/expectedHashArguments';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';

import { normalizeVaultPath } from '../access/vaultAccess';
import { readDownloadFile } from '../access/readDownloadBytes';
import { assertFilePath } from '../access/vaultFiles';
import { readVaultToolArguments } from '../toolArguments';
import type { VaultToolsConfig } from '../vaultToolsConfig';
import { readSqlStatementArguments } from '../queryWorker/sqlArguments';
import { runSqliteQuery } from '../sqlite/runSqliteQuery';
import { publishSqlite } from '../sqlite/publishSqlite';
import { SQLITE_EXTENSIONS, unpackSqliteImage } from '../sqlite/sqliteFileFormat';

/** SQLite attaches at most 10 databases to one connection, and VACUUM needs one of them. */
const MAX_ATTACHED = 9;
const SQLITE_HEADER = 'SQLite format 3\0';

let activeQueries = 0;

function readDatabasePath(args: ToolArguments) {
    const rawPath = requiredNonEmptyString(args, 'path', 1024);
    const path = normalizeVaultPath(rawPath, 'path');
    const lowerPath = path.toLowerCase();

    if (!SQLITE_EXTENSIONS.some((extension) => lowerPath.endsWith(extension))) {
        throw invalidArguments(`Only ${SQLITE_EXTENSIONS.join(', ')} files are supported`);
    }

    return path;
}

function readAttachedDatabases(value: unknown) {
    const entries = value ?? [];

    if (!Array.isArray(entries) || entries.length > MAX_ATTACHED) {
        throw invalidArguments(`attach must be an array of at most ${MAX_ATTACHED} databases`);
    }

    const names = new Set([
        'main',
        'temp',
    ]);

    return entries.map((entry: unknown) => {
        const args = readToolArguments(entry, [
            'name',
            'path',
        ]);
        const name = requiredNonEmptyString(args, 'name');
        const lowerName = name.toLowerCase();

        if (!/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(name) || names.has(lowerName)) {
            throw invalidArguments('Names in attach must be unique SQL identifiers other than main and temp');
        }

        names.add(lowerName);

        return {
            name,
            path: readDatabasePath(args),
        };
    });
}

export function parseSqliteQuery(input: unknown) {
    const args = readVaultToolArguments(input, 'sqlite_query');

    return {
        path: readDatabasePath(args),
        /** undefined reads the file, a hash changes it, and null creates it. */
        expectedHash: args.expectedHash === undefined || args.expectedHash === null
            ? args.expectedHash
            : readExpectedHash(args, 'expectedHash'),
        attach: readAttachedDatabases(args.attach),
        ...readSqlStatementArguments(args),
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

async function readDatabase({
    config, path, maxBytes, execution,
}: {
    config: VaultToolsConfig;
    path: string;
    maxBytes: Bytes;
    execution: CommandExecution;
}) {
    assertFilePath(config, path);
    const {
        bytes, hash, size,
    } = await readDownloadFile(config, path, execution, {
        offset: 0,
        length: maxBytes,
        maxBytes,
    });

    const image = await unpackSqliteImage({
        path,
        content: bytes,
        maxImageBytes: maxBytes,
    });

    assertSqliteImage(image, path);

    return {
        source: {
            path,
            hash,
            size,
        },
        imageSize: image.byteLength,
        base64: Buffer.from(image).toString('base64'),
    };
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
        const { path, expectedHash } = input;
        let remainingBytes = MAX_FILE_BYTES;
        const main = expectedHash === null
            ? null
            : await readDatabase({
                config,
                path,
                maxBytes: remainingBytes,
                execution,
            });

        if (main && expectedHash !== undefined && expectedHash !== main.source.hash) {
            throw new CommandError('conflict', 'Database changed; use its current hash', {
                currentHash: main.source.hash,
                hash: main.source.hash,
            });
        }

        remainingBytes -= main?.imageSize ?? 0;
        const attached = [];

        for (const { name, path: attachedPath } of input.attach) {
            const {
                source, imageSize, base64,
            } = await readDatabase({
                config,
                path: attachedPath,
                maxBytes: remainingBytes,
                execution,
            });

            remainingBytes -= imageSize;
            attached.push({
                name,
                source,
                base64,
            });
        }

        const { database, ...result } = await runSqliteQuery({
            main: main?.base64 ?? null,
            attached: attached.map(({ name, base64 }) => {
                return {
                    name,
                    base64,
                };
            }),
            writable: expectedHash !== undefined,
            sql: input.sql,
            params: input.params,
            maxRows: input.maxRows,
        }, execution);

        execution.throwIfAborted();
        let saved = main?.source;

        if (database !== null && expectedHash !== undefined) {
            const publication = await publishSqlite({
                config,
                path,
                expectedHash,
                image: Buffer.from(database, 'base64'),
                execution,
            });

            saved = {
                path,
                ...publication,
            };
        }

        if (!saved) {
            throw invalidArguments('The SQL created nothing, so the file was not created; start with CREATE TABLE');
        }

        return {
            ...result,
            ...saved,
            changed: database !== null,
            attached: attached.map(({ name, source }) => {
                return {
                    name,
                    ...source,
                };
            }),
            durationMs: Math.round(performance.now() - start),
        };
    } finally {
        activeQueries--;
    }
});
