import { hashContent } from 'senaev-utils/src/files/contentHash';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultWrite } from './VaultFileManager';

/**
 * The write for `VaultFileManager.write` that creates the file, or replaces it when it exists.
 * `existingText` is the text that was read from the file, `undefined` when there was no file: the
 * file is replaced only if it still has this text.
 */
export function createOrReplaceFile({
    path, existingText, newText,
}: {
    path: RelativePath;
    existingText: string | undefined;
    newText: string;
}): VaultWrite {
    const content = Buffer.from(newText);

    if (existingText === undefined) {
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
        expectedHash: hashContent(existingText),
    };
}
