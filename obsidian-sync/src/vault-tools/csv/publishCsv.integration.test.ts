import { readFile, writeFile } from 'node:fs/promises';

import {
    afterEach, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import { hashBytes } from '../access/vaultFiles';
import * as vaultFiles from '../access/vaultFiles';

import { publishCsv } from './publishCsv';

let vault: TestVault | undefined;
const original = 'id\n001\n';
const updated = 'id\n002\n';
const buffer = Buffer.from(original);
const expectedHash = hashBytes(buffer);

afterEach(async () => {
    vi.restoreAllMocks();
    await vault?.remove();
});

it('rechecks the source before publishing', async () => {
    const active = await createTestVault({ 'data.csv': original });

    vault = active;
    vi.spyOn(vaultFiles, 'resolveExistingFile').mockImplementationOnce(async () => {
        const dataPath = active.path('data.csv');

        await writeFile(dataPath, 'id\nexternal\n');

        return active.path('data.csv');
    });
    const commandExecution = createCommandExecution();
    const publishCsvResult = publishCsv(active.config, {
        path: 'data.csv',
        expectedHash,
        original,
        csv: updated,
    }, commandExecution);

    await expect(publishCsvResult).rejects.toMatchObject({ code: 'conflict' });
    const dataPath = active.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe('id\nexternal\n');
});

it('reserves the path while preparing a publication and releases it after cancellation', async () => {
    const active = await createTestVault({ 'data.csv': original });

    vault = active;
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const blocked = new Promise<void>((resolve) => {
        release = resolve;
    });

    vi.spyOn(vaultFiles, 'resolveExistingFile').mockImplementationOnce(async () => {
        entered();
        await blocked;

        return active.path('data.csv');
    });
    const controller = new AbortController();
    const args = {
        path: 'data.csv',
        expectedHash,
        original,
        csv: updated,
    };
    const commandExecution2 = createCommandExecution({ signal: controller.signal });
    const first = publishCsv(active.config, args, commandExecution2);
    const aborted = expect(first).rejects.toThrow('cancelled');

    await started;
    const commandExecution3 = createCommandExecution();
    const publishCsvResult = publishCsv(active.config, args, commandExecution3);

    await expect(publishCsvResult).rejects.toMatchObject({ code: 'conflict' });
    controller.abort(new Error('cancelled'));
    release();
    await aborted;
    const dataPath = active.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(original);
    vi.restoreAllMocks();
    const commandExecution = createCommandExecution();
    const saved = await publishCsv(active.config, args, commandExecution);

    expect(saved).not.toHaveProperty('diff');
    expect(saved).not.toHaveProperty('diffTruncated');
    const updatedBytes = Buffer.from(updated);

    expect(saved).toMatchObject({
        changed: true,
        hash: hashBytes(updatedBytes),
    });
});

it.each([
    'created',
    'changed',
    'removed',
])('rejects params %s between the snapshot and publication', async (mode) => {
    const { unlink } = await import('node:fs/promises');
    const params = '{"sort":[]}';
    const active = await createTestVault({
        'data.csv': original,
        ...mode === 'created' ? {} : { 'csv.params.json': params },
    });

    vault = active;
    vi.spyOn(vaultFiles, 'resolveExistingFile').mockImplementationOnce(async () => {
        if (mode === 'removed') {
            const csvParamsPath = active.path('csv.params.json');

            await unlink(csvParamsPath);
        } else {
            const csvParamsPath2 = active.path('csv.params.json');

            await writeFile(csvParamsPath2, '{"sort":[{"expression":"id","direction":"DESC"}]}');
        }

        return active.path('data.csv');
    });
    let paramsHash: string | null = null;

    if (mode !== 'created') {
        const paramsBuffer = Buffer.from(params);

        paramsHash = hashBytes(paramsBuffer);
    }

    const execution = createCommandExecution();
    const publishCsvResult = publishCsv(active.config, {
        path: 'data.csv',
        expectedHash,
        original,
        csv: updated,
        paramsHash,
    }, execution);

    await expect(publishCsvResult).rejects.toMatchObject({ code: 'conflict' });
    const dataPath = active.path('data.csv');
    const dataContents = await readFile(dataPath, 'utf8');

    expect(dataContents).toBe(original);
});
