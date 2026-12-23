import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { hashBytes } from '../vault-tools/access/vaultFiles';
import { publishSqlite } from '../vault-tools/sqlite/publishSqlite';
import { packSqliteImage, unpackSqliteImage } from '../vault-tools/sqlite/sqliteFileFormat';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { convertTransactions } from './convertTransactions';
import { verifyTransactions, type VerifiedYear } from './verifyTransactions';

export const TRANSACTIONS_FOLDER = '@senaev/finances/transactions';
export const DATABASE_PATH = `${TRANSACTIONS_FOLDER}/transactions.sqlite.gz`;
/** Our alert for files that Obsidian Sync will soon refuse fires above this size. */
const MAX_DATABASE_BYTES = 4500000;

export type ConversionReport = {
    years: (VerifiedYear & { sha256: string })[];
    /** `size` and `sha256` are those of the compressed file. */
    database: { path: string; size: number; unpackedSize: number; sha256: string };
    saved: boolean;
};

async function readCsvs(config: VaultToolsConfig, year: string | null) {
    const folder = join(config.root, TRANSACTIONS_FOLDER);
    const names = await readdir(folder);
    const csvs = names.filter((name) => /^\d{4}\.csv$/.test(name) && (year === null || name === `${year}.csv`)).toSorted();
    const files = [];

    for (const name of csvs) {
        const path = join(folder, name);
        const bytes = await readFile(path);

        files.push({
            year: name.slice(0, 4),
            // fatal: a byte that is not UTF-8 must stop the conversion, not become a replacement character.
            text: new TextDecoder('utf-8', {
                fatal: true,
                ignoreBOM: true,
            }).decode(bytes),
            sha256: hashBytes(bytes),
        });
    }

    if (files.length === 0) {
        throw new Error('No yearly CSV found');
    }

    return files;
}

/**
 * Converts the yearly CSVs and verifies the result in memory. `check` stops there; `save` then
 * creates the database file, which must not exist, reads it back and verifies it again.
 * The CSVs are only read.
 */
export async function runTransactionsConversion({
    config, mode, year,
}: {
    config: VaultToolsConfig;
    mode: 'check' | 'save';
    /** Checks one year only; null converts all of them. */
    year: string | null;
}): Promise<ConversionReport> {
    if (mode === 'save' && year !== null) {
        throw new Error('save converts all years');
    }

    const files = await readCsvs(config, year);
    const image = convertTransactions(files);
    const verified = verifyTransactions(files, image);
    const packed = await packSqliteImage(DATABASE_PATH, image);

    if (packed.byteLength > MAX_DATABASE_BYTES) {
        throw new Error(`${DATABASE_PATH} would exceed ${MAX_DATABASE_BYTES} bytes`);
    }

    if (mode === 'save') {
        await publishSqlite({
            config,
            path: DATABASE_PATH,
            expectedHash: null,
            image,
            execution: createCommandExecution(),
        });
        const absolutePath = join(config.root, DATABASE_PATH);
        const content = await readFile(absolutePath);
        const savedImage = await unpackSqliteImage({
            path: DATABASE_PATH,
            content,
            maxImageBytes: MAX_FILE_BYTES,
        });

        verifyTransactions(files, savedImage);
    }

    const filesAfter = await readCsvs(config, year);
    const hashesBefore = files.map(({ sha256 }) => sha256).join();
    const hashesAfter = filesAfter.map(({ sha256 }) => sha256).join();

    if (hashesAfter !== hashesBefore) {
        throw new Error(`The CSVs changed during the conversion${mode === 'save' ? '; delete the new database and run it again' : ''}`);
    }

    return {
        years: verified.map((result, index) => {
            return {
                ...result,
                sha256: files[index]!.sha256,
            };
        }),
        database: {
            path: DATABASE_PATH,
            size: packed.byteLength,
            unpackedSize: image.byteLength,
            sha256: hashBytes(packed),
        },
        saved: mode === 'save',
    };
}
