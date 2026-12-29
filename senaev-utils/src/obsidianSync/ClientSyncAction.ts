import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';

import type { ClientPathConflictResolution } from './choosePathConflictResolution';

/**
 * One thing that the sync did on this device, for its sync log. It never has the text of a note.
 */
export type ClientSyncAction =
    | { type: 'uploaded' | 'downloaded'; path: RelativePath }
    | { type: 'deleted_here' | 'deleted_on_server'; path: RelativePath }
    | { type: 'merged'; path: RelativePath; linesKeptTwice: UnsignedInteger }
    | { type: 'conflict_resolved'; path: RelativePath; resolution: ClientPathConflictResolution }
    /** The server already had a newer version, so the device gets it and tries again. */
    | { type: 'upload_outdated'; path: RelativePath }
    | { type: 'connection_lost' | 'connection_restored' }
    | { type: 'failed'; path: RelativePath | null; message: string };
