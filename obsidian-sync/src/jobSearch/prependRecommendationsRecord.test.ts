import { readFile, writeFile } from 'node:fs/promises';

import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { JOB_SEARCH_RECOMMENDATIONS_LOG_PATH } from '../vaultPaths';

import { prependRecommendationsRecord } from './prependRecommendationsRecord';

const HEADER = '# LLM Recommendations Log\n\n---\n';
const HEADING = '## [[2026-11-22]] 04:00 UTC';

let vault: TestVault;

function readLog(): Promise<string> {
    const absolutePath = vault.path(JOB_SEARCH_RECOMMENDATIONS_LOG_PATH);

    return readFile(absolutePath, 'utf8');
}

afterEach(() => vault.remove());

describe('prependRecommendationsRecord', () => {
    it('adds a record once: a retry with the same heading changes nothing', async () => {
        vault = await createTestVault({ [JOB_SEARCH_RECOMMENDATIONS_LOG_PATH]: HEADER });
        const { files } = vault.config;

        const added = await prependRecommendationsRecord({
            files,
            heading: HEADING,
            text: 'Apply',
        });
        const addedAgain = await prependRecommendationsRecord({
            files,
            heading: HEADING,
            text: 'Apply',
        });
        const log = await readLog();

        expect(added).toBe(true);
        expect(addedAgain).toBe(false);
        expect(log).toBe(`${HEADER}\n${HEADING}\n\nApply\n`);
    });

    it('does not create the missing note', async () => {
        vault = await createTestVault({});

        const result = prependRecommendationsRecord({
            files: vault.config.files,
            heading: HEADING,
            text: 'Apply',
        });

        await expect(result).rejects.toMatchObject({ code: 'not_found' });
    });

    it('keeps an edit made after the note was read', async () => {
        vault = await createTestVault({ [JOB_SEARCH_RECOMMENDATIONS_LOG_PATH]: HEADER });
        const { files } = vault.config;
        const edited = `${HEADER}\nMy comment\n`;
        const absolutePath = vault.path(JOB_SEARCH_RECOMMENDATIONS_LOG_PATH);

        const result = prependRecommendationsRecord({
            files: {
                readText: async (options) => {
                    const content = await files.readText(options);

                    await writeFile(absolutePath, edited);

                    return content;
                },
                write: (options) => files.write(options),
            },
            heading: HEADING,
            text: 'Apply',
        });

        await expect(result).rejects.toMatchObject({ code: 'conflict' });
        const log = await readLog();

        expect(log).toBe(edited);
    });
});
