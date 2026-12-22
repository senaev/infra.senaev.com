import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { hashBytes } from '../vault-tools/access/vaultFiles';
import { publishSqlite } from '../vault-tools/sqlite/publishSqlite';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { convertTransactions, type TransactionDatabases } from './convertTransactions';
import { verifyTransactions, type VerifiedYear } from './verifyTransactions';

export const TRANSACTIONS_FOLDER = '@senaev/finances/transactions';
/** Our alert for files that Obsidian Sync will soon refuse fires above this size. */
const MAX_DATABASE_BYTES = 4500000;
/** transactions.sqlite is saved last, so it exists only when the comments do. */
const DATABASE_FILES = [
    {
        key: 'oldComments',
        path: `${TRANSACTIONS_FOLDER}/comments-until-2021.sqlite`,
    },
    {
        key: 'newComments',
        path: `${TRANSACTIONS_FOLDER}/comments-from-2022.sqlite`,
    },
    {
        key: 'transactions',
        path: `${TRANSACTIONS_FOLDER}/transactions.sqlite`,
    },
] as const;

export type ConversionReport = {
    years: (VerifiedYear & { sha256: string })[];
    databases: { path: string; size: number; sha256: string }[];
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
 * creates the database files, which must not exist, reads them back and verifies them again.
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
    const databases = convertTransactions(files);
    const verified = verifyTransactions(files, databases);

    for (const { key, path } of DATABASE_FILES) {
        if (databases[key].byteLength > MAX_DATABASE_BYTES) {
            throw new Error(`${path} would exceed ${MAX_DATABASE_BYTES} bytes`);
        }
    }

    if (mode === 'save') {
        const execution = createCommandExecution();

        for (const { key, path } of DATABASE_FILES) {
            await publishSqlite({
                config,
                path,
                expectedHash: null,
                bytes: databases[key],
                execution,
            });
        }

        const saved: Partial<TransactionDatabases> = {};

        for (const { key, path } of DATABASE_FILES) {
            const absolutePath = join(config.root, path);

            saved[key] = await readFile(absolutePath);
        }

        verifyTransactions(files, saved as TransactionDatabases);
    }

    const filesAfter = await readCsvs(config, year);
    const hashesBefore = files.map(({ sha256 }) => sha256).join();
    const hashesAfter = filesAfter.map(({ sha256 }) => sha256).join();

    if (hashesAfter !== hashesBefore) {
        throw new Error(`The CSVs changed during the conversion${mode === 'save' ? '; delete the new database files and run it again' : ''}`);
    }

    return {
        years: verified.map((result, index) => {
            return {
                ...result,
                sha256: files[index]!.sha256,
            };
        }),
        databases: DATABASE_FILES.map(({ key, path }) => {
            return {
                path,
                size: databases[key].byteLength,
                sha256: hashBytes(databases[key]),
            };
        }),
        saved: mode === 'save',
    };
}
