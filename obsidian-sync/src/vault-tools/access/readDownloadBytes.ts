import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import type { FilePart } from '../../vault-store/readFilePart';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { assertFilePath } from './vaultFiles';

let activeReads = 0;
const MAX_ACTIVE_READS = 2;

type ByteRange = { offset: number; length: number; maxBytes?: number };

/** Shared process-wide admission for metadata, chunks and legacy resource reads, including parallel tools. */
export async function readDownloadFile(config: VaultToolsConfig, path: string, execution: CommandExecution, range?: ByteRange): Promise<FilePart> {
    execution.throwIfAborted();
    if (activeReads >= MAX_ACTIVE_READS) {
        throw new CommandError('conflict', 'Download capacity is busy; retry shortly', {
            reason: 'download_capacity',
            retryable: true,
        });
    }

    activeReads++;
    try {
        assertFilePath(config, path);

        return await config.files.readPart({
            path,
            offset: range?.offset ?? 0,
            length: range?.length ?? MAX_FILE_BYTES,
            maxBytes: range?.maxBytes ?? MAX_FILE_BYTES,
            execution,
        });
    } finally {
        activeReads--;
    }
}
