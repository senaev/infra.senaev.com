import type { RelativePath } from '../types/Path/RelativePath';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';

import { hashFileContent } from './hashFileContent';
import type { SyncApi } from './SyncApi';

/** Fails when the server has another version by now. The next sync gets that version with the changes. */
export async function downloadFile({
    readServerFile, path, hash,
}: {
    readServerFile: SyncApi['readFile'];
    path: RelativePath;
    hash: Sha256Hash;
}): Promise<Uint8Array> {
    const content = await readServerFile(path);

    if (await hashFileContent(content) !== hash) {
        throw new Error('The file has just changed on the server');
    }

    return content;
}
