import type { RelativePath } from '../types/Path/RelativePath';

import type { SyncConflictReport } from './SyncApi';

/**
 * One thing that the sync did on this device, for its sync log. It never has the text of a note.
 */
export type ClientSyncAction =
    | { type: 'uploaded' | 'downloaded'; path: RelativePath }
    | { type: 'deleted_here' | 'deleted_on_server'; path: RelativePath }
    /** The merged file or the conflicted copy is saved at this path, and is uploaded next. */
    | { type: 'conflict_resolved'; path: RelativePath; result: SyncConflictReport['result'] }
    /** The server already had a newer version, so the device gets it and tries again. */
    | { type: 'upload_outdated'; path: RelativePath }
    | { type: 'connection_lost' | 'connection_restored' }
    | { type: 'failed'; path: RelativePath | null; message: string };
