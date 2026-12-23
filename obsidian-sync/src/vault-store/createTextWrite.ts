import { hashContent } from 'senaev-utils/src/files/contentHash';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultWrite } from './VaultFileManager';

/** The write that changes `before`, the text read from the file, to `after`; `undefined` when there was no file. */
export function createTextWrite({
    path, before, after,
}: {
    path: RelativePath;
    before: string | undefined;
    after: string;
}): VaultWrite {
    const content = Buffer.from(after);

    if (before === undefined) {
        return {
            operation: 'create',
            path,
            content,
        };
    }

    return {
        operation: 'replace',
        path,
        content,
        expectedHash: hashContent(before),
    };
}
