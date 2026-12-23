import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { assertWritableText, MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { findNoteByName } from '../vault-tools/access/findNoteByName';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { hasRecord, insertRecordAfterHeader } from './insertRecordAfterHeader';

/**
 * Receives each job search round's answer through `POST /job-search/recommendations`, from
 * cluster-helper's job search round (`cluster-helper/src/jobSearchRound/`), which posts the same text to Telegram: the note
 * never depends on an LLM copying it.
 */
export const JOB_SEARCH_RECOMMENDATIONS_LOG_NOTE_NAME = 'LLM Recommendations Log';

/**
 * Adds a record at the top of the LLM Recommendations Log. The note must exist: its header is
 * written by hand. Fails with `conflict`, and writes nothing, when something else changes the note
 * at the same time. Returns false when a record with this heading is already there: n8n retries a
 * request whose answer was lost after the write.
 */
export async function prependRecommendationsRecord({
    config, heading, text,
}: {
    config: VaultToolsConfig;
    heading: string;
    text: string;
}): Promise<boolean> {
    const execution = createCommandExecution();
    const path = await findNoteByName({
        config,
        name: JOB_SEARCH_RECOMMENDATIONS_LOG_NOTE_NAME,
        execution,
    });
    const before = await config.files.readText({
        path,
        maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        execution,
    });

    if (hasRecord(before, heading)) {
        return false;
    }

    const after = insertRecordAfterHeader(before, heading, text);

    assertWritableText(after);

    await config.files.write({
        writes: [
            {
                operation: 'replace',
                path,
                content: Buffer.from(after),
                expectedHash: hashContent(before),
            },
        ],
        execution,
    });

    return true;
}
