import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { assertWritableText, MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { JOB_SEARCH_RECOMMENDATIONS_LOG_PATH } from '../vaultPaths';

import { hasRecord, insertRecordAfterHeader } from './insertRecordAfterHeader';

/**
 * Adds a record at the top of the LLM Recommendations Log. The note must exist: its header is
 * written by hand. Fails with `conflict`, and writes nothing, when something else changes the note
 * at the same time. Returns false when a record with this heading is already there: n8n retries a
 * request whose answer was lost after the write.
 */
export async function prependRecommendationsRecord({
    files, heading, text,
}: {
    files: Pick<VaultFileManager, 'readText' | 'write'>;
    heading: string;
    text: string;
}): Promise<boolean> {
    const execution = createCommandExecution();
    const before = await files.readText({
        path: JOB_SEARCH_RECOMMENDATIONS_LOG_PATH,
        maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        execution,
    });

    if (hasRecord(before, heading)) {
        return false;
    }

    const after = insertRecordAfterHeader(before, heading, text);

    assertWritableText(after);

    await files.write({
        writes: [
            {
                operation: 'replace',
                path: JOB_SEARCH_RECOMMENDATIONS_LOG_PATH,
                content: Buffer.from(after),
                expectedHash: hashContent(before),
            },
        ],
        execution,
    });

    return true;
}
