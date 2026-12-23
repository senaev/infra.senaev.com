import { readFile, writeFile } from 'node:fs/promises';

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { JOB_SEARCH_RECOMMENDATIONS_LOG_NOTE_NAME, prependRecommendationsRecord } from './prependRecommendationsRecord';

const PATH = `some folder/${JOB_SEARCH_RECOMMENDATIONS_LOG_NOTE_NAME}.md`;
const HEADER = '# LLM Recommendations Log\n\n---\n';
const HEADING = '## [[2026-11-22]] 04:00 UTC';

let vault: TestVault;

function readLog(): Promise<string> {
    const absolutePath = vault.path(PATH);

    return readFile(absolutePath, 'utf8');
}

function addRecord(): Promise<boolean> {
    return prependRecommendationsRecord({
        config: vault.config,
        heading: HEADING,
        text: 'Apply',
    });
}

afterEach(() => vault.remove());

describe('prependRecommendationsRecord', () => {
    it('adds a record once: a retry with the same heading changes nothing', async () => {
        vault = await createTestVault({ [PATH]: HEADER });

        const added = await addRecord();
        const addedAgain = await addRecord();
        const log = await readLog();

        expect(added).toBe(true);
        expect(addedAgain).toBe(false);
        expect(log).toBe(`${HEADER}\n${HEADING}\n\nApply\n`);
    });

    it('does not create the missing note', async () => {
        vault = await createTestVault({});

        const result = addRecord();

        await expect(result).rejects.toMatchObject({ code: 'not_found' });
    });

    it('keeps an edit made after the note was read', async () => {
        vault = await createTestVault({ [PATH]: HEADER });
        const edited = `${HEADER}\nMy comment\n`;
        const absolutePath = vault.path(PATH);

        vi.spyOn(vault.config.files, 'readText').mockImplementationOnce(async () => {
            await writeFile(absolutePath, edited);

            return HEADER;
        });

        const result = addRecord();

        await expect(result).rejects.toMatchObject({ code: 'conflict' });
        const log = await readLog();

        expect(log).toBe(edited);
    });
});
