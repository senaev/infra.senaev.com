import { readFile } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import { JOB_SEARCH_RECOMMENDATIONS_LOG_PATH } from '../vaultPaths';

import { hasRecord, insertRecordAfterHeader } from './insertRecordAfterHeader';

/**
 * Adds a record at the top of the LLM Recommendations Log. The note must exist: its header is
 * written by hand. It takes the same per-file lock as the vault tools, so it cannot race with
 * an edit through the Obsidian MCP. Returns false when a record with this heading is already
 * there: n8n retries a request whose answer was lost after the write.
 */
export async function prependRecommendationsRecord(heading: string, text: string): Promise<boolean> {
    const execution = createCommandExecution();

    return await withExclusiveFileWrite({
        path: JOB_SEARCH_RECOMMENDATIONS_LOG_PATH,
        execution,
        run: async () => {
            const content = await readFile(JOB_SEARCH_RECOMMENDATIONS_LOG_PATH, 'utf8');

            if (hasRecord(content, heading)) {
                return false;
            }

            const updatedContent = insertRecordAfterHeader(content, heading, text);

            await replaceFileAtomically({
                absolutePath: JOB_SEARCH_RECOMMENDATIONS_LOG_PATH,
                content: updatedContent,
                signal: undefined,
            });

            return true;
        },
    });
}
