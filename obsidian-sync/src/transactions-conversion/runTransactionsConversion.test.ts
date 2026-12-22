import {
    readdir, readFile, writeFile,
} from 'node:fs/promises';

import {
    afterEach, beforeEach, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { runTransactionsConversion, TRANSACTIONS_FOLDER } from './runTransactionsConversion';
import { trickyYears } from './test-utils/transactionsCsv.test-util';

const [
    csv2021,
    csv2022,
] = trickyYears();
const CSV_NAMES = [
    '2021.csv',
    '2022.csv',
    'csv.params.json',
];
let vault: TestVault;

beforeEach(async () => {
    vault = await createTestVault({
        [`${TRANSACTIONS_FOLDER}/2021.csv`]: csv2021!.text,
        [`${TRANSACTIONS_FOLDER}/2022.csv`]: csv2022!.text,
        [`${TRANSACTIONS_FOLDER}/csv.params.json`]: '{}',
    });
});

afterEach(async () => {
    await vault.remove();
});

async function folderNames() {
    const folder = vault.path(TRANSACTIONS_FOLDER);
    const names = await readdir(folder);

    return names.toSorted();
}

it('checks all years without saving', async () => {
    const report = await runTransactionsConversion({
        config: vault.config,
        mode: 'check',
        year: null,
    });
    const names = await folderNames();

    expect(report).toMatchObject({
        years: [
            { rows: 3 },
            { rows: 1 },
        ],
        saved: false,
    });
    expect(names).toEqual(CSV_NAMES);
});

it('checks one year', async () => {
    const report = await runTransactionsConversion({
        config: vault.config,
        mode: 'check',
        year: '2022',
    });

    expect(report.years).toHaveLength(1);
    expect(report.years[0]).toMatchObject({
        year: '2022',
        rows: 1,
    });
});

it('saves the databases next to the unchanged CSVs', async () => {
    const report = await runTransactionsConversion({
        config: vault.config,
        mode: 'save',
        year: null,
    });
    const names = await folderNames();
    const csvPath = vault.path(`${TRANSACTIONS_FOLDER}/2021.csv`);
    const csv = await readFile(csvPath, 'utf8');

    expect(report.saved).toBe(true);
    expect(names).toEqual([
        ...CSV_NAMES.slice(0, 2),
        'comments-from-2022.sqlite',
        'comments-until-2021.sqlite',
        'csv.params.json',
        'transactions.sqlite',
    ]);
    expect(csv).toBe(csv2021!.text);
});

it('never replaces an existing database', async () => {
    const path = vault.path(`${TRANSACTIONS_FOLDER}/comments-until-2021.sqlite`);

    await writeFile(path, 'existing');
    const result = runTransactionsConversion({
        config: vault.config,
        mode: 'save',
        year: null,
    });

    await expect(result).rejects.toMatchObject({ code: 'already_exists' });
    const content = await readFile(path, 'utf8');

    expect(content).toBe('existing');
});
