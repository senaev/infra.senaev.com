import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type {
    SyncVersion, SyncWriteRequest, SyncWriteResponse,
} from 'senaev-utils/src/obsidianSync/SyncApi';

import type { VaultDeviceTimes, VaultFileManager } from '../vault-store/VaultFileManager';

import type { ServerIndex } from './ServerIndex';

export type DeviceChange =
    | { type: 'file'; content: Uint8Array; times: VaultDeviceTimes }
    | { type: 'folder' }
    | { type: 'deleted' };

/** What a device names in every change. */
export type DeviceChangeTarget = Pick<SyncWriteRequest, 'path' | 'stateId' | 'replacedVersion'>;

/**
 * Saves the change only when the device has seen the last version of the path. Fails when the disk has a change that the
 * index does not know yet, for example by `ob`: the next quick check finds it.
 */
export function saveDeviceChange({ index, files }: {
    index: ServerIndex;
    files: Pick<VaultFileManager, 'createFolder' | 'deleteFolder' | 'runWithoutOtherWrites' | 'write' | 'writeFromDevice'>;
}, {
    path, stateId, replacedVersion, change,
}: DeviceChangeTarget & { change: DeviceChange }): Promise<SyncWriteResponse> {
    const execution = createCommandExecution();
    const target = {
        path,
        execution,
    };
    const getVersion = (): SyncVersion => index.getRow(path)?.version ?? 0;

    return files.runWithoutOtherWrites({
        paths: [path],
        execution,
        run: async () => {
            if (index.getLastChange().stateId !== stateId || getVersion() !== replacedVersion) {
                return { result: 'outdated' };
            }

            const replaced = index.getRow(path)?.entry;

            if (replaced?.type === 'folder' && change.type !== 'folder') {
                // Another device has added something that this one has not seen.
                if (index.hasSomethingInFolder(path)) {
                    return { result: 'outdated' };
                }

                await files.deleteFolder(target);
            }

            if (replaced?.type === 'file' && change.type !== 'file') {
                await files.write({
                    writes: [
                        {
                            operation: 'remove',
                            path,
                            expectedHash: replaced.hash,
                        },
                    ],
                    execution,
                });
            }

            if (change.type === 'folder' && replaced?.type !== 'folder') {
                await files.createFolder(target);
            }

            if (change.type === 'file') {
                await files.writeFromDevice({
                    ...target,
                    content: change.content,
                    deviceTimes: change.times,
                    expectedHash: replaced?.type === 'file' ? replaced.hash : null,
                });
            }

            return {
                result: 'saved',
                version: getVersion(),
            };
        },
    });
}
