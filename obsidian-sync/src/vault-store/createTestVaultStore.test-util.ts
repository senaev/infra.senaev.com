import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';

import { ServerIndex } from '../sync-server/ServerIndex';

import { VaultStore } from './VaultStore';

/** A store with its own empty index in memory, for the tests that do not look into the index. */
export function createTestVaultStore(root: AbsolutePath): VaultStore {
    return new VaultStore({
        root,
        index: new ServerIndex(':memory:'),
    });
}
