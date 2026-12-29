import type { RelativePath } from '../../types/Path/RelativePath';
import type { UnixTimeMs } from '../../types/Time/UnixTimeMs';
import { getObjectEntries } from '../../utils/Object/getObjectEntries/getObjectEntries';

import type { MemorySyncClient } from './createMemorySyncClient.test-util';

export type FileTexts = Record<RelativePath, string>;

export function writeFiles({
    client, files, modifiedAt,
}: { client: MemorySyncClient; files: FileTexts; modifiedAt: UnixTimeMs }): void {
    for (const [
        path,
        text,
    ] of getObjectEntries(files)) {
        client.edit({
            path,
            text,
            modifiedAt,
        });
    }
}

/** The user writes the files after the first sync, whose files have the modification time 1. */
export function editFiles(client: MemorySyncClient, files: FileTexts): void {
    writeFiles({
        client,
        files,
        modifiedAt: 2,
    });
}
